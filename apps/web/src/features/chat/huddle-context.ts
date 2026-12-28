import { createContext, useContext } from 'react';
import type { ChatHuddle } from '@akshar/shared';
import type { CallState, HuddleCall } from './huddle-call';

export interface HuddleReaction {
  id: number;
  userId: string;
  emoji: string;
}

export interface HuddleContextValue {
  /** The huddle the reader is in with this window. */
  call: HuddleCall | null;
  state: CallState | null;
  /** The open huddle of a conversation. */
  huddleOf: (channelId: string) => ChatHuddle | undefined;
  join: (channelId: string) => void;
  leave: () => void;
  reactions: HuddleReaction[];
  /** The large view with everybody's picture. */
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const HuddleContext = createContext<HuddleContextValue | null>(null);

export function useHuddle(): HuddleContextValue {
  const value = useContext(HuddleContext);
  if (!value) throw new Error('useHuddle must be used within a HuddleProvider');
  return value;
}
