import type {
  ChatActivity,
  ChatChannelInput,
  ChatChannelListItem,
  ChatChannelUpdate,
  ChatConversationDetail,
  ChatFile,
  ChatHome,
  ChatHuddle,
  ChatHuddleJoin,
  ChatHuddleJoined,
  ChatHuddleSignal,
  ChatHuddleState,
  ChatMessage,
  ChatMessageInput,
  ChatMessagePage,
  ChatOrderChannel,
  ChatOrderType,
  ChatPageQuery,
  ChatPrefs,
  ChatProfileInput,
  ChatSavedMessage,
  ChatScheduled,
  ChatThread,
  ChatThreadSummary,
} from '@akshar/shared';
import { api, API_BASE } from '../lib/api';

const data = async <T>(request: Promise<{ data: T }>): Promise<T> => (await request).data;

export interface ChatSearch {
  q?: string;
  from?: string;
  channelId?: string;
  hasFile?: boolean;
  since?: string;
  until?: string;
}

export const chatService = {
  home: () => data(api.get<ChatHome>('/chat/home')),
  setProfile: (input: ChatProfileInput) => api.patch('/chat/me', input),
  setIdle: (idle: boolean) => api.put('/chat/idle', { idle }),

  threads: () => data(api.get<ChatThreadSummary[]>('/chat/threads')),
  activity: () => data(api.get<ChatActivity[]>('/chat/activity')),
  saved: () => data(api.get<ChatSavedMessage[]>('/chat/saved')),
  scheduled: () => data(api.get<ChatScheduled[]>('/chat/scheduled')),
  cancelScheduled: (id: string) => api.delete(`/chat/scheduled/${id}`),
  search: (query: ChatSearch) => data(api.get<ChatMessage[]>('/chat/search', query)),

  channels: () => data(api.get<ChatChannelListItem[]>('/chat/channels')),
  order: (type: ChatOrderType, id: string) => data(api.get<ChatOrderChannel>(`/chat/orders/${type}/${id}`)),
  openOrder: (type: ChatOrderType, id: string) => data(api.post<{ channelId: string }>(`/chat/orders/${type}/${id}`)),
  createChannel: (input: ChatChannelInput) => data(api.post<ChatConversationDetail>('/chat/channels', input)),
  updateChannel: (id: string, input: ChatChannelUpdate) => api.patch(`/chat/channels/${id}`, input),
  openDirect: (memberIds: string[]) => data(api.post<ChatConversationDetail>('/chat/direct', { memberIds })),
  detail: (id: string) => data(api.get<ChatConversationDetail>(`/chat/channels/${id}`)),
  join: (id: string) => api.post(`/chat/channels/${id}/join`),
  addMembers: (id: string, memberIds: string[]) => api.post(`/chat/channels/${id}/members`, { memberIds }),
  removeMember: (id: string, memberId: string) => api.delete(`/chat/channels/${id}/members/${memberId}`),
  setPrefs: (id: string, prefs: ChatPrefs) => api.patch(`/chat/channels/${id}/prefs`, prefs),
  markRead: (id: string, seq: number, unread = false) => api.post(`/chat/channels/${id}/read`, { seq, unread }),
  typing: (id: string, parentId: string | null) => api.post(`/chat/channels/${id}/typing`, { parentId }),
  pins: (id: string) => data(api.get<ChatMessage[]>(`/chat/channels/${id}/pins`)),
  files: (id: string) => data(api.get<ChatMessage[]>(`/chat/channels/${id}/files`)),
  messages: (id: string, query: ChatPageQuery) =>
    data(api.get<ChatMessagePage>(`/chat/channels/${id}/messages`, query)),
  send: (id: string, input: ChatMessageInput) => data(api.post<ChatMessage>(`/chat/channels/${id}/messages`, input)),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return data(api.upload<ChatFile>(`/chat/channels/${id}/files`, form));
  },
  discardFile: (id: string) => api.delete(`/chat/files/${id}`),

  joinHuddle: (id: string, input: ChatHuddleJoin) =>
    data(api.post<ChatHuddleJoined>(`/chat/channels/${id}/huddle`, input)),
  updateHuddle: (id: string, input: ChatHuddleState) =>
    data(api.put<{ huddle: ChatHuddle; rev: number }>(`/chat/channels/${id}/huddle`, input)),
  leaveHuddle: (id: string, session: string) => api.lastWord(`/chat/channels/${id}/huddle/leave`, { session }),
  signalHuddle: (id: string, input: ChatHuddleSignal) => api.post(`/chat/channels/${id}/huddle/signal`, input),
  ringHuddle: (id: string, memberIds: string[]) => api.post(`/chat/channels/${id}/huddle/ring`, { memberIds }),
  declineHuddle: (id: string) => api.post(`/chat/channels/${id}/huddle/decline`),
  reactHuddle: (id: string, emoji: string) => api.post(`/chat/channels/${id}/huddle/reaction`, { emoji }),

  edit: (id: string, body: string) => data(api.patch<ChatMessage>(`/chat/messages/${id}`, { body })),
  remove: (id: string) => api.delete(`/chat/messages/${id}`),
  react: (id: string, emoji: string, on: boolean) =>
    data(api.put<ChatMessage>(`/chat/messages/${id}/reactions`, { emoji, on })),
  pin: (id: string, on: boolean) => data(api.put<ChatMessage>(`/chat/messages/${id}/pin`, { on })),
  save: (id: string, on: boolean, remindAt: string | null = null) =>
    api.put(`/chat/messages/${id}/saved`, { on, remindAt }),
  thread: (id: string) => data(api.get<ChatThread>(`/chat/messages/${id}/thread`)),
  readThread: (id: string, seq: number) => api.post(`/chat/messages/${id}/thread/read`, { seq }),
  followThread: (id: string, on: boolean) => api.put(`/chat/messages/${id}/thread/follow`, { on }),
};

export const chatFileUrl = (id: string, download = false) =>
  `${API_BASE}/chat/files/${id}${download ? '?download=1' : ''}`;
