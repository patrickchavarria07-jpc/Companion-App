import { appName, type StoredMessage, type Usage } from '../shared/protocol';
import type { ChatMessage } from './types';

/** Renders token accounting from a provider into a short status string. */
export function formatTokens(usage: Usage): string {
  if (usage.totalTokens != null) return usage.totalTokens.toLocaleString() + ' tokens';
  const parts: string[] = [];
  if (usage.promptTokens != null) parts.push(usage.promptTokens.toLocaleString() + ' in');
  if (usage.completionTokens != null) parts.push(usage.completionTokens.toLocaleString() + ' out');
  return parts.length ? parts.join(' / ') : 'token usage unavailable';
}

/** Maps a rendered chat message to the shape persisted on disk. */
export function toStored(message: ChatMessage): StoredMessage {
  return {
    id: message.id,
    role: message.role,
    ...(message.search ? { search: true } : {}),
    content: message.content,
    ...(message.sources?.length ? { sources: message.sources } : {}),
    ...(message.documents?.length ? { documents: message.documents } : {}),
    ...(message.images?.length
      ? { images: message.images.map(({ name, width, height }) => ({ name, width, height })) }
      : {}),
  };
}

export function formatMarkdownExport(messages: ChatMessage[], title = appName + ' conversation'): string {
  const lines = ['# ' + title, ''];
  for (const message of messages) {
    lines.push(message.role === 'user' ? '## You' : '## ' + appName, '');
    message.images?.forEach(image => lines.push(`*[Image: ${image.name}]*`, ''));
    message.documents?.forEach(file => lines.push(`*[Document: ${file.name}]*`, ''));
    lines.push(message.content);
    if (message.sources?.length) {
      lines.push('', '### Web sources');
      message.sources
        .filter(source => /^(https?:|mailto:)/i.test(source.url))
        .forEach((source, idx) => lines.push(`${idx + 1}. [${source.title}](${source.url})`));
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Saves the conversation as a Markdown file through the browser download flow. */
export function downloadMarkdown(messages: ChatMessage[], title?: string) {
  const blob = new Blob([formatMarkdownExport(messages, title)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `agila-${new Date().toISOString().slice(0, 10)}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Just now", "5 min ago", "Yesterday", or a short date, for the conversation list. */
export function relativeTime(timestamp: number, now = Date.now()): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return days + ' days ago';
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
