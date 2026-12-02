import { contextBridge, ipcRenderer } from 'electron';
import type { CaptureChannels, CaptureOverlayBridge } from '../shared/protocol';

const capture: CaptureOverlayBridge = {
  frame: () => ipcRenderer.invoke('buddy:captureFrame' satisfies keyof CaptureChannels),
  ready: () => ipcRenderer.send('buddy:captureReady' satisfies keyof CaptureChannels),
  finish: selection => ipcRenderer.send('buddy:captureFinish' satisfies keyof CaptureChannels, selection),
};
contextBridge.exposeInMainWorld('buddy', capture);
