import { useSyncExternalStore } from 'react';

/** Choices that belong to this computer rather than to the person. */
interface ChatSettings {
  sound: boolean;
  desktop: boolean;
}
const KEY = 'akshar.chat.settings';
const watchers = new Set<() => void>();

function load(): ChatSettings {
  try {
    return { sound: true, desktop: true, ...(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as object) };
  } catch {
    return { sound: true, desktop: true };
  }
}
let current = load();

export const chatSettings = {
  get: () => current,
  set(change: Partial<ChatSettings>) {
    current = { ...current, ...change };
    window.localStorage.setItem(KEY, JSON.stringify(current));
    for (const w of watchers) w();
  },
};

export const useChatSettings = () =>
  useSyncExternalStore((watcher) => {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  }, chatSettings.get);

/** A notification of the computer itself, when the browser may show them. A click brings the ERP to the front. */
export function showDesktopNote(title: string, body: string, tag: string, onClick?: () => void): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const note = new Notification(title, { body, tag, icon: '/favicon.png' });
    note.onclick = () => {
      window.focus();
      onClick?.();
      note.close();
    };
  } catch {
    // Phones only allow these from a service worker; the badge still shows that something is waiting.
  }
}

let audio: AudioContext | null = null;
let lastSound = 0;

/** Two soft notes. Browsers stay silent until the page has been clicked once. */
export function playSound(): void {
  if (typeof AudioContext === 'undefined' || Date.now() - lastSound < 1500) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  lastSound = Date.now();
  audio ??= new AudioContext();
  [660, 880].forEach((frequency, i) => {
    const start = audio!.currentTime + i * 0.11;
    const tone = audio!.createOscillator();
    const volume = audio!.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    tone.connect(volume).connect(audio!.destination);
    tone.start(start);
    tone.stop(start + 0.25);
  });
}
