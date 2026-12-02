import type { Message, WebSource } from '../shared/protocol';

/** A message as rendered in the panel. `search` remembers whether the turn used web search (for Retry/Edit). */
export type ChatMessage = Message & { id: string; sources?: WebSource[]; search?: boolean };

/** Which screen fills the panel body. The conversation stays mounted (hidden) behind the others. */
export type View = 'chat' | 'settings' | 'chats';
