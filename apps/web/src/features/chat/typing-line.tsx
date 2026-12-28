import { useSyncExternalStore } from 'react';
import { useChat } from './chat-context';
import { typingStore } from './chat-live';

/** "Asha is typing". Always takes its line, so that nothing jumps. `place` is the thread or conversation. */
export function TypingLine({ place }: { place: string }) {
  const chat = useChat();
  const ids = useSyncExternalStore(typingStore.subscribe, typingStore.get).get(place) ?? [];
  const names = ids.map(chat.nameOf);
  const text =
    names.length === 0
      ? ''
      : names.length === 1
        ? `${names[0]} is typing…`
        : names.length === 2
          ? `${names[0]} and ${names[1]} are typing…`
          : 'Several people are typing…';
  return (
    <p aria-live="polite" className="h-5 truncate px-1 text-xs leading-5 text-muted-foreground">
      {text}
    </p>
  );
}
