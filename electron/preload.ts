import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AgentChunk, Buddy, CaptureChannels, StreamEvent } from '../shared/protocol';

const voiceShortcutListeners = new Set<() => void>();
let queuedVoiceShortcuts = 0;
ipcRenderer.on('buddy:voiceShortcut', () => {
  if (!voiceShortcutListeners.size) {
    queuedVoiceShortcuts++;
    return;
  }
  voiceShortcutListeners.forEach(callback => callback());
});

const buddy: Buddy = {
  expand: open => ipcRenderer.invoke('buddy:expand', open),
  drag: phase => ipcRenderer.send('buddy:drag', phase),
  resizeWindow: (edge, phase) => ipcRenderer.send('buddy:resize', edge, phase),
  resetPanelSize: () => ipcRenderer.send('buddy:reset-panel-size'),
  hide: () => ipcRenderer.send('buddy:hide'),
  quit: () => ipcRenderer.send('buddy:quit'),
  onBeforeQuit: callback => subscribe<number>('buddy:beforeQuit', id => {
    void callback().then(
      () => ipcRenderer.send('buddy:quitFlushed', id, true),
      () => ipcRenderer.send('buddy:quitFlushed', id, false),
    );
  }),
  settings: provider => ipcRenderer.invoke('buddy:settings', provider),
  save: settings => ipcRenderer.invoke('buddy:save', settings),
  attach: file => {
    const path = webUtils.getPathForFile(file);
    if (!path) return Promise.reject(new Error('Choose a file saved on this computer.'));
    return ipcRenderer.invoke('buddy:attach', path);
  },
  clipboardImage: () => ipcRenderer.invoke('buddy:clipboardImage'),
  captureRegion: () => ipcRenderer.invoke('buddy:captureRegion' satisfies keyof CaptureChannels),
  onCaptureImage: callback => {
    const channel = 'buddy:captureImage' satisfies keyof CaptureChannels;
    const listener = (_event: Electron.IpcRendererEvent, ...args: CaptureChannels[typeof channel]['args']) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  remove: id => ipcRenderer.invoke('buddy:remove', id),
  chat: (id, messages, search) => ipcRenderer.invoke('buddy:chat', id, messages, search),
  chooseAgentRepository: workspaceId => workspaceId === undefined
    ? ipcRenderer.invoke('buddy:chooseAgentRepository')
    : ipcRenderer.invoke('buddy:chooseAgentRepository', workspaceId),
  githubRepositories: () => ipcRenderer.invoke('buddy:githubRepositories'),
  chooseGitHubRepository: (name, action, workspaceId) => ipcRenderer.invoke('buddy:chooseGitHubRepository', name, action, workspaceId),
  agentTask: (id, input, runId, retry) => retry === undefined
    ? ipcRenderer.invoke('buddy:agentTask', id, input, runId)
    : ipcRenderer.invoke('buddy:agentTask', id, input, runId, retry),
  agentApplyLocally: id => ipcRenderer.invoke('buddy:agentApplyLocally', id),
  agentCreatePullRequest: id => ipcRenderer.invoke('buddy:agentCreatePullRequest', id),
  agentRevertFile: (id, path) => ipcRenderer.invoke('buddy:agentRevertFile', id, path),
  agentRefreshPullRequest: id => ipcRenderer.invoke('buddy:agentRefreshPullRequest', id),
  agentMergePullRequest: id => ipcRenderer.invoke('buddy:agentMergePullRequest', id),
  agentDiscard: id => ipcRenderer.invoke('buddy:agentDiscard', id),
  onAgentProgress: callback => subscribe('buddy:agentProgress', callback),
  onAgentChunk: callback => subscribe<AgentChunk>('buddy:agentChunk', callback),
  cancel: () => ipcRenderer.send('buddy:cancel'),
  conversations: () => ipcRenderer.invoke('buddy:conversations'),
  loadConversation: id => ipcRenderer.invoke('buddy:loadConversation', id),
  saveConversation: conversation => ipcRenderer.invoke('buddy:saveConversation', conversation),
  renameConversation: (id, title) => ipcRenderer.invoke('buddy:renameConversation', id, title),
  deleteConversation: id => ipcRenderer.invoke('buddy:deleteConversation', id),
  setActiveConversation: id => ipcRenderer.invoke('buddy:setActiveConversation', id),
  clipboard: () => ipcRenderer.invoke('buddy:clipboard'),
  writeClipboard: text => ipcRenderer.invoke('buddy:writeClipboard', text),
  onChunk: callback => {
    const listener = (_event: Electron.IpcRendererEvent, chunk: StreamEvent) => callback(chunk);
    ipcRenderer.on('buddy:chunk', listener);
    return () => ipcRenderer.removeListener('buddy:chunk', listener);
  },
  onOpen: callback => {
    const listener = (_event: Electron.IpcRendererEvent, open: boolean) => callback(open);
    ipcRenderer.on('buddy:open', listener);
    return () => ipcRenderer.removeListener('buddy:open', listener);
  },
  onClipboardImage: callback => {
    const listener = () => callback();
    ipcRenderer.on('buddy:clipboardImage', listener);
    return () => ipcRenderer.removeListener('buddy:clipboardImage', listener);
  },
  onVoiceShortcut: callback => {
    voiceShortcutListeners.add(callback);
    while (queuedVoiceShortcuts) {
      queuedVoiceShortcuts--;
      callback();
    }
    return () => { voiceShortcutListeners.delete(callback); };
  },
  onSelection: callback => {
    const listener = (_event: Electron.IpcRendererEvent, text: string) => callback(text);
    ipcRenderer.on('buddy:selection', listener);
    return () => ipcRenderer.removeListener('buddy:selection', listener);
  },
  checkForUpdates: () => ipcRenderer.invoke('buddy:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('buddy:downloadUpdate'),
  installUpdate: () => ipcRenderer.send('buddy:installUpdate'),
  onUpdateAvailable: callback => subscribe('buddy:updateAvailable', callback),
  onUpdateProgress: callback => subscribe('buddy:updateProgress', callback),
  onUpdateReady: callback => subscribe('buddy:updateReady', callback),
  onUpdateError: callback => subscribe('buddy:updateError', callback),
};

/** Subscribes to a main-process event with a typed payload and returns the unsubscribe function. */
function subscribe<T>(channel: string, callback: (payload: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}
contextBridge.exposeInMainWorld('buddy', buddy);
