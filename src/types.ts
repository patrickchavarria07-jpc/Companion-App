import type { Attachment, AudioPayload, ImagePayload, Message, WebSource } from '../shared/protocol';

/**
 * An image in the composer or in a sent message. `payload` and `url` (an object URL for the
 * thumbnail) exist only in memory; after a restart a saved message keeps just the name and size.
 */
export type AttachedImage = {
  id: string;
  name: string;
  width: number;
  height: number;
  payload?: ImagePayload;
  url?: string;
  source?: 'capture';
};

export type CaptureAction = 'explain' | 'copy' | 'translate';

/** A message as rendered in the panel. `search` remembers whether the turn used web search (for Retry/Edit). */
export type ChatMessage = Message & {
  id: string;
  sources?: WebSource[];
  search?: boolean;
  images?: AttachedImage[];
  documents?: Attachment[];
  /** Kept in memory for retry/follow-up turns; intentionally omitted from persisted conversations. */
  audio?: AudioPayload;
};

/** Which screen fills the panel body. The conversation stays mounted (hidden) behind the others. */
export type View = 'chat' | 'settings' | 'chats';
