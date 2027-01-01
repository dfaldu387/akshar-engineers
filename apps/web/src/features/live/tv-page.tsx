import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { TvPairing } from '@akshar/shared';
import { ApiError } from '../../lib/api';
import { LIVE_MS, tvService } from '../../services/live.service';
import { TvBoard } from './tv-board';
import { TvJobPage } from './tv-job';
import { Message, type Layout } from './tv-parts';

/*
 * Seen from across a room, with nobody to scroll or click. The page is laid out for a fixed number of rem and the
 * rem follows the screen, so it fills any television, monitor or tablet, lying or upright, without scrolling.
 * Browsers in televisions are old: no CSS or JavaScript newer than about 2019 here.
 */
/** The least width and height in rem that each layout needs. What a screen has beyond it goes to the lists. */
const NEEDS = { wide: [78, 43.9], tall: [60, 66] } as const;
/** Loads the page anew now and then, which brings new versions of the ERP to a screen that is never switched off. */
const RELOAD_MS = 6 * 3_600_000;

/** Sizes the page to the screen. Only a phone scrolls: fitted to it, the text would be too small to read. */
function useLayout(): Layout {
  const [layout, setLayout] = useState<Layout>('wide');
  useLayoutEffect(() => {
    const root = document.documentElement;
    const fit = () => {
      const { innerWidth: w, innerHeight: h } = window;
      const next: Layout = Math.min(w, h) < 420 || w < 600 ? 'phone' : w < h * 1.2 ? 'tall' : 'wide';
      setLayout(next);
      root.style.fontSize = next === 'phone' ? '' : `${Math.min(w / NEEDS[next][0], h / NEEDS[next][1])}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      root.style.fontSize = '';
    };
  }, []);
  return layout;
}

/** A button to hide the bars of the browser. It shows while somebody moves a mouse, touches or presses a key. */
function FullScreenButton() {
  const [shown, setShown] = useState(true);
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setShown(false), 6000);
    };
    const changed = () => setFull(Boolean(document.fullscreenElement));
    const events = ['mousemove', 'touchstart', 'keydown'];
    wake();
    events.forEach((e) => window.addEventListener(e, wake));
    document.addEventListener('fullscreenchange', changed);
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
      document.removeEventListener('fullscreenchange', changed);
    };
  }, []);
  if (!shown || full || !document.fullscreenEnabled) return null;
  return (
    <button
      type="button"
      className="fixed bottom-6 right-6 z-50 rounded-lg bg-primary px-5 py-3 text-lg font-semibold text-primary-foreground shadow-lg"
      onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}
    >
      Full screen
    </button>
  );
}

/** Asks the screen to stay on, where the browser can. */
function useStayAwake(): void {
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, []);
}

export function TvPage() {
  const layout = useLayout();
  const { jobId } = useParams();
  useStayAwake();
  const live = useQuery({
    queryKey: ['tv', 'live'],
    queryFn: tvService.live,
    refetchInterval: LIVE_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });
  const status = live.error instanceof ApiError ? live.error.status : null;
  const works = live.isSuccess;
  useEffect(() => {
    if (!works) return;
    const timer = window.setTimeout(() => window.location.reload(), RELOAD_MS);
    return () => window.clearTimeout(timer);
  }, [works]);

  return (
    <div className="dark">
      <div className="min-h-[calc(100vh-var(--notice-height))] bg-background text-sm text-foreground">
        {status === 401 ? (
          <Pairing onConnected={() => void live.refetch()} />
        ) : status === 402 ? (
          <Message title="The subscription has ended">Renew it in the ERP to see the dashboard again.</Message>
        ) : jobId ? (
          <TvJobPage key={jobId} id={jobId} layout={layout} />
        ) : live.data ? (
          <TvBoard live={live.data} failed={live.isError} layout={layout} />
        ) : (
          <Message title={live.isError ? 'Cannot reach the server' : 'Loading…'}>
            {live.isError ? 'Trying again by itself. Check the internet connection of the TV.' : null}
          </Message>
        )}
        {layout === 'phone' ? null : <FullScreenButton />}
      </div>
    </div>
  );
}

/** Shows a code until somebody types it in the ERP. */
function Pairing({ onConnected }: { onConnected: () => void }) {
  const [pairing, setPairing] = useState<TvPairing | null>(null);
  const done = useRef(onConnected);
  done.current = onConnected;
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    let current: TvPairing | null = null;
    const step = async () => {
      let wait = 3000;
      try {
        if (!current) {
          current = await tvService.pair();
          if (!stopped) setPairing(current);
        } else {
          const { status } = await tvService.claim(current.secret);
          if (stopped) return;
          if (status === 'connected') return done.current();
          if (status === 'expired') {
            current = null;
            wait = 0;
          }
        }
      } catch {
        wait = 15_000;
      }
      if (!stopped) timer = window.setTimeout(() => void step(), wait);
    };
    void step();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);
  const host = window.location.host;
  return (
    <Message title="Connect this TV">
      <p className="my-8 font-heading text-[6rem] font-semibold leading-none tracking-widest text-foreground">
        {pairing ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}` : '··· ···'}
      </p>
      <p>
        On a computer or phone, open <span className="font-semibold text-foreground">{host}</span> and sign in.
      </p>
      <p className="mt-2">
        Choose <span className="font-semibold text-foreground">Live Dashboard</span>, then{' '}
        <span className="font-semibold text-foreground">Show on TV</span>, and type this code.
      </p>
    </Message>
  );
}
