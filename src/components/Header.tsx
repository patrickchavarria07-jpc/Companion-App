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
export function Header({ view, agentMode, onToggle, onCollapse, onQuit, dragHandlers }: {
  view: View;
  /** Agent mode swaps the header bot to its shades variant; omitted keeps the normal emblem. */
  agentMode?: boolean;
  onToggle: (view: Exclude<View, 'chat'>) => void;
  onCollapse: () => void;
  onQuit: () => void;
  dragHandlers: DragHandlers;
}) {
  return (
    <header className="bar" title="Drag to move" {...dragHandlers}>
      <button className="bar-bot" aria-label={'Collapse ' + appName} title={'Collapse ' + appName} onClick={onCollapse}><Bot shades={agentMode} /></button>
      <div className="identity"><h1 title={appTagline}>{appName} <span className="app-version" title={'Version ' + appVersion}>v{appVersion}</span></h1></div>
      <button className="icon" title="Chats" aria-label="Chats" aria-pressed={view === 'chats'} onClick={() => onToggle('chats')}>☰</button>
      <button className="icon" title="Settings" aria-label="Settings" aria-pressed={view === 'settings'} onClick={() => onToggle('settings')}>⚙</button>
      <button className="icon" title="Collapse (Esc)" aria-label="Collapse" onClick={onCollapse}>−</button>
      <button className="icon quit" title="Quit or hide" aria-label="Quit" onClick={onQuit}>×</button>
    </header>
  );
}
