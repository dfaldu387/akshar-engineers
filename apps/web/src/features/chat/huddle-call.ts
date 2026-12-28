import type { ChatHuddle, ChatHuddleMember, ChatHuddleState, ChatIceServer } from '@akshar/shared';
import { ApiError } from '../../lib/api';
import { chatService } from '../../services/chat.service';

/** Every connection carries these three, always in this order, so switching one on needs no new agreement. */
const KINDS = ['audio', 'camera', 'screen'] as const;
type Kind = (typeof KINDS)[number];

type SignalBody = { type: 'offer' | 'answer'; sdp: string } | { type: 'ice'; candidates: RTCIceCandidateInit[] };
/** `pc` names the connection that sent it, because a window may have to start a new one. */
type Signal = SignalBody & { n: number; pc: string };

const BEAT_MS = 15_000;
/** How long two browsers get to connect before they try once more. */
const RETRY_MS = 8000;
/** After the server restarted, everybody needs a moment to report in again. Until then nobody has left. */
const RETURN_MS = 25_000;
const LOUD = 0.02;

export type DeviceKind = 'microphone' | 'camera' | 'speaker';
const DEVICES_KEY = 'akshar.huddle.devices';
export type DeviceChoice = Partial<Record<DeviceKind, string>>;
export function chosenDevices(): DeviceChoice {
  try {
    return JSON.parse(window.localStorage.getItem(DEVICES_KEY) ?? '{}') as DeviceChoice;
  } catch {
    return {};
  }
}

export interface Remote {
  streams: Partial<Record<Kind, MediaStream>>;
  connected: boolean;
}

export interface CallState {
  channelId: string;
  session: string;
  /** False until the microphone was asked for and the server let us in. */
  joined: boolean;
  startedAt: string | null;
  members: ChatHuddleMember[];
  mine: Omit<ChatHuddleState, 'session'>;
  hasMicrophone: boolean;
  camera: MediaStream | null;
  screen: MediaStream | null;
  remotes: ReadonlyMap<string, Remote>;
  /** Sessions of the people who are talking. */
  speaking: ReadonlySet<string>;
  devices: DeviceChoice;
}

interface Peer {
  session: string;
  id: string;
  /** The `id` on the other side, once it is known. */
  otherId: string | null;
  pc: RTCPeerConnection;
  /** One of the two makes all offers, so that they never cross. */
  offers: boolean;
  /** Number of the latest offer. Answers and addresses that belong to an older one are ignored. */
  n: number;
  offeredAt: number;
  remote: Remote;
  candidates: RTCIceCandidateInit[];
  incoming: Promise<void>;
  outgoing: Promise<void>;
}

/** Why huddles cannot work in this browser, or null when they can. */
export function huddleObstacle(): string | null {
  if (!window.isSecureContext) return 'Huddles need a secure address (https://). Ask your administrator to set it up.';
  if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices) {
    return 'This browser does not support huddles. Use a current version of Chrome, Edge, Firefox or Safari.';
  }
  return null;
}

export const canShareScreen = () => typeof navigator.mediaDevices?.getDisplayMedia === 'function';

function deviceError(err: unknown, what: string): string {
  const name = (err as DOMException | undefined)?.name;
  if (name === 'NotAllowedError') return `The browser may not use your ${what}. Allow it beside the web address.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found on this device.`;
  if (name === 'NotReadableError') return `Another program is using your ${what}.`;
  return `Your ${what} could not be started.`;
}

/**
 * One stay in a huddle: the reader's microphone, camera and screen, and a direct connection to every other window.
 * The server only passes on the messages with which two windows find each other.
 */
export class HuddleCall {
  state: CallState;
  private peers = new Map<string, Peer>();
  private tracks: Record<Kind, MediaStreamTrack | null> = { audio: null, camera: null, screen: null };
  private iceServers: ChatIceServer[] = [];
  private rev = 0;
  private returnedAt = 0;
  private userOf = new Map<string, string>();
  /** What came over the live connection before the answer to joining. */
  private early: (() => void)[] = [];
  private ended = false;
  private pushing: Promise<void> | null = null;
  private pushAgain = false;
  private wasSharing = false;
  private timers: number[] = [];
  private audioContext: AudioContext | null = null;
  private meter: {
    analyser: AnalyserNode;
    data: Float32Array<ArrayBuffer>;
    source: MediaStreamAudioSourceNode;
  } | null = null;
  private heard = new Map<string, number>();

  constructor(
    channelId: string,
    private readonly meId: string,
    private readonly on: {
      change: () => void;
      message: (text: string) => void;
      /** Called once, with a reason unless the reader left on purpose. */
      end: (reason: string | null) => void;
    },
  ) {
    this.state = {
      channelId,
      session: crypto.randomUUID(),
      joined: false,
      startedAt: null,
      members: [],
      mine: { muted: false, camera: false, sharing: false, handRaised: false },
      hasMicrophone: false,
      camera: null,
      screen: null,
      remotes: new Map(),
      speaking: new Set(),
      devices: chosenDevices(),
    };
  }

  private set(change: Partial<CallState>): void {
    this.state = { ...this.state, ...change };
    this.on.change();
  }

  private get report(): ChatHuddleState {
    return { session: this.state.session, ...this.state.mine };
  }

  async start(): Promise<void> {
    await this.openMicrophone();
    if (!this.state.hasMicrophone) this.set({ mine: { ...this.state.mine, muted: true } });
    if (this.ended) return;
    try {
      await this.join(false);
    } catch (err) {
      return this.end((err as Error).message);
    }
    if (this.ended) return;
    this.timers = [
      window.setInterval(() => void this.push(), BEAT_MS),
      window.setInterval(() => this.checkPeers(), 2000),
      window.setInterval(() => this.listenForSpeech(), 200),
    ];
    navigator.mediaDevices.addEventListener('devicechange', this.onDeviceChange);
  }

  private async join(rejoin: boolean): Promise<void> {
    const { channelId, session } = this.state;
    const { huddle, rev, iceServers } = await chatService.joinHuddle(channelId, { ...this.report, rejoin });
    if (this.ended) {
      // Left while the server was still answering.
      chatService.leaveHuddle(channelId, session);
      return;
    }
    this.iceServers = iceServers;
    if (rejoin) this.returnedAt = Date.now();
    this.set({ joined: true });
    this.apply(huddle, rev);
    for (const run of this.early.splice(0)) run();
  }

  /** Takes the state of the huddle from the server, unless a newer one is known. */
  apply(huddle: ChatHuddle | null, rev: number): void {
    if (this.ended || rev < this.rev) return;
    if (!this.state.joined) {
      this.early.push(() => this.apply(huddle, rev));
      return;
    }
    this.rev = rev;
    const me = huddle?.members.find((m) => m.userId === this.meId);
    if (!huddle || !me) {
      // Lost our place, for instance after the computer slept. Reporting in gets it back or says why not.
      void this.push();
      return;
    }
    if (me.session !== this.state.session) return this.end('You joined this huddle from another window');
    if (this.wasSharing && !me.sharing && huddle.members.some((m) => m.sharing)) this.stopScreen();
    this.wasSharing = me.sharing;
    this.set({ members: huddle.members, startedAt: huddle.startedAt });
    const others = huddle.members.filter((m) => m !== me).map((m) => m.session);
    for (const m of huddle.members) this.userOf.set(m.session, m.userId);
    const returning = Date.now() - this.returnedAt < RETURN_MS;
    // Somebody who came back with a new window does not need the old connection.
    const isBack = (session: string) => huddle.members.some((m) => m.userId === this.userOf.get(session));
    for (const [session, { pc }] of this.peers) {
      if (!others.includes(session) && !(returning && pc.connectionState === 'connected' && !isBack(session)))
        this.closePeer(session);
    }
    for (const session of others) this.peer(session);
    this.limitBandwidth();
  }

  /** Tells the server how things are. One at a time, so that an older report cannot overtake a newer one. */
  push(): Promise<void> {
    if (this.pushing) {
      this.pushAgain = true;
      return this.pushing;
    }
    const run = async () => {
      do {
        this.pushAgain = false;
        if (this.ended || !this.state.joined) return;
        try {
          const { huddle, rev } = await chatService.updateHuddle(this.state.channelId, this.report);
          this.apply(huddle, rev);
        } catch (err) {
          const status = err instanceof ApiError ? err.status : 0;
          if (status === 404) {
            await this.join(true).catch((e: unknown) => {
              const again = e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429);
              if (!again) this.end((e as Error).message);
            });
          } else if (status === 401 || status === 402 || status === 403 || status === 409) {
            this.end((err as Error).message);
          }
          // Otherwise the server is out of reach for a moment. The sound goes on, and the next report catches up.
        }
      } while (this.pushAgain);
    };
    this.pushing = run().finally(() => {
      this.pushing = null;
    });
    return this.pushing;
  }

  end(reason: string | null = null): void {
    if (this.ended) return;
    this.ended = true;
    for (const t of this.timers) window.clearInterval(t);
    navigator.mediaDevices.removeEventListener('devicechange', this.onDeviceChange);
    for (const session of [...this.peers.keys()]) this.closePeer(session);
    for (const kind of KINDS) this.stopTrack(kind);
    void this.audioContext?.close().catch(() => undefined);
    if (this.state.joined) chatService.leaveHuddle(this.state.channelId, this.state.session);
    this.on.end(reason);
  }

  /* The reader's own microphone, camera and screen */

  private stopTrack(kind: Kind): void {
    const track = this.tracks[kind];
    this.tracks[kind] = null;
    if (!track) return;
    track.onended = null;
    track.stop();
  }

  /** Puts a track in place of the previous one, for everybody. */
  private use(kind: Kind, track: MediaStreamTrack | null): void {
    this.stopTrack(kind);
    this.tracks[kind] = track;
    for (const peer of this.peers.values()) {
      const sender = peer.pc.getTransceivers()[KINDS.indexOf(kind)]?.sender;
      sender
        ?.replaceTrack(track)
        .then(() => this.limitBandwidth())
        .catch(() => undefined);
    }
  }

  private async openMicrophone(): Promise<boolean> {
    const wanted = this.state.devices.microphone;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(wanted ? { deviceId: { ideal: wanted } } : {}),
        },
      });
      const track = stream.getAudioTracks()[0]!;
      if (this.ended) {
        track.stop();
        return false;
      }
      track.enabled = !this.state.mine.muted;
      // Unplugged: go on with whatever else there is.
      track.onended = () => {
        void this.openMicrophone().then((ok) => (ok ? undefined : this.setMuted(true)));
      };
      this.use('audio', track);
      this.measure(track);
      this.set({ hasMicrophone: true });
      return true;
    } catch (err) {
      if (this.ended) return false;
      this.stopTrack('audio');
      this.set({ hasMicrophone: false });
      this.on.message(`${deviceError(err, 'microphone')} You can still listen.`);
      return false;
    }
  }

  private change(mine: Partial<CallState['mine']>): void {
    this.set({ mine: { ...this.state.mine, ...mine } });
    void this.push();
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!muted && !this.state.hasMicrophone && !(await this.openMicrophone())) return;
    if (this.tracks.audio) this.tracks.audio.enabled = !muted;
    this.change({ muted });
  }

  setHand(handRaised: boolean): void {
    this.change({ handRaised });
  }

  async setCamera(on: boolean): Promise<void> {
    if (!on) {
      this.use('camera', null);
      this.set({ camera: null });
      return this.change({ camera: false });
    }
    const wanted = this.state.devices.camera;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 360 },
          frameRate: { ideal: 24 },
          ...(wanted ? { deviceId: { ideal: wanted } } : {}),
        },
      });
      const track = stream.getVideoTracks()[0]!;
      if (this.ended) return track.stop();
      track.onended = () => void this.setCamera(false);
      this.use('camera', track);
      this.set({ camera: stream });
      this.change({ camera: true });
    } catch (err) {
      if (!this.ended) this.on.message(deviceError(err, 'camera'));
    }
  }

  private stopScreen(): void {
    this.use('screen', null);
    this.set({ screen: null, mine: { ...this.state.mine, sharing: false } });
  }

  async setSharing(on: boolean): Promise<void> {
    if (!on) {
      this.stopScreen();
      return this.change({ sharing: false });
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } } });
      const track = stream.getVideoTracks()[0]!;
      if (this.ended) return track.stop();
      // Text and drawings have to stay sharp; movement may be less smooth.
      track.contentHint = 'detail';
      track.onended = () => void this.setSharing(false);
      this.use('screen', track);
      this.set({ screen: stream });
      this.change({ sharing: true });
    } catch (err) {
      // Closing the browser's own window for choosing a screen is not a problem to report.
      if (!this.ended && (err as DOMException).name !== 'NotAllowedError') this.on.message(deviceError(err, 'screen'));
    }
  }

  setDevice(kind: DeviceKind, id: string): void {
    const devices = { ...this.state.devices, [kind]: id };
    window.localStorage.setItem(DEVICES_KEY, JSON.stringify(devices));
    this.set({ devices });
    if (kind === 'microphone') void this.openMicrophone();
    if (kind === 'camera' && this.state.mine.camera) void this.setCamera(true);
  }

  private onDeviceChange = () => {
    // A headset that is plugged in while there was no microphone at all.
    if (!this.state.hasMicrophone) return;
    if (this.tracks.audio?.readyState === 'ended') void this.openMicrophone();
  };

  /* The connections to the others */

  private peer(session: string): Peer {
    const known = this.peers.get(session);
    if (known) return known;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer: Peer = {
      session,
      id: crypto.randomUUID(),
      otherId: null,
      pc,
      offers: this.state.session < session,
      n: 0,
      offeredAt: 0,
      remote: {
        streams: {},
        connected: false,
      },
      candidates: [],
      incoming: Promise.resolve(),
      outgoing: Promise.resolve(),
    };
    this.peers.set(session, peer);
    pc.ontrack = (e) => {
      const kind = KINDS[pc.getTransceivers().indexOf(e.transceiver)];
      if (!kind) return;
      // A new stream each time: players do not reliably start on one that was empty at first.
      peer.remote = { ...peer.remote, streams: { ...peer.remote.streams, [kind]: new MediaStream([e.track]) } };
      this.showRemotes();
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      // They come in bursts; sent together they make far fewer requests.
      if (peer.candidates.push(e.candidate.toJSON()) > 1) return;
      const { n } = peer;
      window.setTimeout(() => {
        const candidates = peer.candidates.splice(0);
        if (n === peer.n) this.send(peer, { type: 'ice', candidates });
      }, 60);
    };
    pc.onconnectionstatechange = () => {
      const connected = pc.connectionState === 'connected';
      if (connected !== peer.remote.connected) {
        peer.remote = { ...peer.remote, connected };
        this.showRemotes();
        if (connected) this.limitBandwidth();
      }
    };
    this.showRemotes();
    if (peer.offers) {
      for (const kind of KINDS) pc.addTransceiver(kind === 'audio' ? 'audio' : 'video', { direction: 'sendrecv' });
      void this.attach(pc)
        .then(() => this.offer(peer))
        .catch(() => undefined);
    }
    return peer;
  }

  private attach(pc: RTCPeerConnection): Promise<unknown> {
    return Promise.all(pc.getTransceivers().map((t, i) => t.sender.replaceTrack(this.tracks[KINDS[i]!])));
  }

  private showRemotes(): void {
    this.set({ remotes: new Map([...this.peers].map(([session, p]) => [session, p.remote])) });
  }

  private closePeer(session: string): void {
    const peer = this.peers.get(session);
    if (!peer) return;
    this.peers.delete(session);
    peer.pc.onconnectionstatechange = peer.pc.onicecandidate = peer.pc.ontrack = null;
    peer.pc.close();
    this.showRemotes();
  }

  private send(peer: Peer, message: SignalBody): void {
    const signal = { ...message, n: peer.n, pc: peer.id } as Signal;
    // One after the other, because the other side needs them in this order.
    peer.outgoing = peer.outgoing
      .then(() => {
        if (this.ended || this.peers.get(peer.session) !== peer) return undefined;
        const { channelId, session } = this.state;
        return chatService.signalHuddle(channelId, { session, to: peer.session, data: JSON.stringify(signal) });
      })
      // A lost message is made good by the next offer.
      .then(
        () => undefined,
        () => undefined,
      );
  }

  private async offer(peer: Peer): Promise<void> {
    peer.offeredAt = Date.now();
    peer.n += 1;
    peer.candidates = [];
    await peer.pc.setLocalDescription(await peer.pc.createOffer({ iceRestart: peer.n > 1 }));
    this.send(peer, { type: 'offer', sdp: peer.pc.localDescription!.sdp });
  }

  /** A message from another window of this huddle. */
  receive(from: string, data: string): void {
    if (this.ended) return;
    if (!this.state.joined) {
      this.early.push(() => this.receive(from, data));
      return;
    }
    const signal = JSON.parse(data) as Signal;
    const known = this.peers.get(from);
    if (known?.otherId && known.otherId !== signal.pc) {
      // The other window started a new connection, which cannot be joined to this one. Only its offer or its answer
      // says so for certain; addresses may be late ones of the old connection.
      if (signal.type === 'ice') return;
      this.closePeer(from);
      if (signal.type === 'answer') {
        this.peer(from);
        return;
      }
    }
    // An offer may get here just before the news that somebody joined.
    const peer = signal.type === 'offer' ? this.peer(from) : this.peers.get(from);
    if (!peer) return;
    if (signal.type !== 'ice') peer.otherId = signal.pc;
    peer.incoming = peer.incoming.then(() => this.handle(peer, signal)).catch(() => undefined);
  }

  private async handle(peer: Peer, signal: Signal): Promise<void> {
    const { pc } = peer;
    if (signal.type === 'offer') {
      if (peer.offers || signal.n <= peer.n) return;
      peer.n = signal.n;
      peer.candidates = [];
      await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
      for (const t of pc.getTransceivers()) t.direction = 'sendrecv';
      await this.attach(pc);
      await pc.setLocalDescription(await pc.createAnswer());
      this.send(peer, { type: 'answer', sdp: pc.localDescription!.sdp });
      return;
    }
    if (signal.n !== peer.n) return;
    if (signal.type === 'ice') {
      for (const c of signal.candidates) await pc.addIceCandidate(c).catch(() => undefined);
    } else if (pc.signalingState === 'have-local-offer') {
      await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
    }
  }

  private checkPeers(): void {
    for (const peer of this.peers.values()) {
      if (!peer.offers || peer.pc.connectionState === 'connected') continue;
      if (Date.now() - peer.offeredAt > RETRY_MS) void this.offer(peer).catch(() => undefined);
    }
  }

  /** Everybody gets their own copy, so the more people there are, the smaller each one has to be. */
  private limitBandwidth(): void {
    const others = Math.max(1, this.peers.size);
    const limits = { audio: 40_000, camera: Math.min(700_000, 1_800_000 / others), screen: 4_000_000 / others };
    for (const { pc } of this.peers.values()) {
      pc.getTransceivers().forEach(({ sender }, i) => {
        const parameters = sender.getParameters();
        const encoding = parameters.encodings?.[0];
        const maxBitrate = Math.round(limits[KINDS[i]!]);
        if (!encoding || encoding.maxBitrate === maxBitrate) return;
        encoding.maxBitrate = maxBitrate;
        sender.setParameters(parameters).catch(() => undefined);
      });
    }
  }

  /* Who is talking */

  private measure(track: MediaStreamTrack): void {
    if (typeof AudioContext === 'undefined') return;
    this.audioContext ??= new AudioContext();
    this.meter?.source.disconnect();
    const source = this.audioContext.createMediaStreamSource(new MediaStream([track]));
    const analyser = this.audioContext.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    this.meter = { analyser, source, data: new Float32Array(analyser.fftSize) };
  }

  private listenForSpeech(): void {
    const now = Date.now();
    if (this.meter && !this.state.mine.muted) {
      const { analyser, data } = this.meter;
      analyser.getFloatTimeDomainData(data);
      if (Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length) > LOUD) {
        this.heard.set(this.state.session, now);
      }
    }
    for (const { session, pc } of this.peers.values()) {
      const source = pc.getReceivers()[0]?.getSynchronizationSources?.()[0];
      if (source && (source.audioLevel ?? 0) > LOUD) this.heard.set(session, now);
    }
    // Short pauses between words do not count as silence.
    const speaking = this.state.members
      .filter((m) => !m.muted && now - (this.heard.get(m.session) ?? 0) < 700)
      .map((m) => m.session);
    const { speaking: before } = this.state;
    if (speaking.length !== before.size || speaking.some((s) => !before.has(s)))
      this.set({ speaking: new Set(speaking) });
  }
}
