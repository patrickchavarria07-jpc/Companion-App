import type { PointerEvent } from 'react';
import { appName, appTagline } from '../../shared/protocol';
import { appVersion } from '../version';
import { Bot } from '../Bot';
import type { View } from '../types';

type DragHandlers = {
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(): void;
  onPointerUp(): void;
  onPointerCancel(): void;
  onLostPointerCapture(): void;
};

/**
 * The draggable panel title bar with view toggles and window controls.
 * One line only (name + version): the active provider/model lives in the composer
 * (see `Composer`'s model pill). In Agent mode the header bot wears shades — the one
 * header element that changes with the mode (the launcher keeps the normal logo).
 */
export function Header({ view, agentMode, onToggle, onCollapse, onResetSize, onQuit, dragHandlers }: {
  view: View;
  /** Agent mode swaps the header bot to its shades variant; omitted keeps the normal emblem. */
  agentMode?: boolean;
  onToggle: (view: Exclude<View, 'chat'>) => void;
  onCollapse: () => void;
  /** Snap the panel back to the default size; the button is hidden when not provided. */
  onResetSize?: () => void;
  onQuit: () => void;
  dragHandlers: DragHandlers;
}) {
  return (
    <header className="bar" title="Drag to move" {...dragHandlers}>
      <button className="bar-bot" aria-label={'Collapse ' + appName} title={'Collapse ' + appName} onClick={onCollapse}><Bot shades={agentMode} /></button>
      <div className="identity"><h1 title={appTagline}>{appName} <span className="app-version" title={'Version ' + appVersion}>v{appVersion}</span></h1></div>
      <button className="icon" title="Chats" aria-label="Chats" aria-pressed={view === 'chats'} onClick={() => onToggle('chats')}>☰</button>
      <button className="icon" title="Settings" aria-label="Settings" aria-pressed={view === 'settings'} onClick={() => onToggle('settings')}>⚙</button>
      {onResetSize && (
        <button className="icon" title="Reset window size" aria-label="Reset window size" onClick={onResetSize}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
        </button>
      )}
      <button className="icon" title="Collapse (Esc)" aria-label="Collapse" onClick={onCollapse}>−</button>
      <button className="icon quit" title="Quit or hide" aria-label="Quit" onClick={onQuit}>×</button>
    </header>
  );
}
