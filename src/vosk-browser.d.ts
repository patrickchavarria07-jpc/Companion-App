declare module '@lichess-org/vosk-browser' {
  import type { VoskModel } from './offline-speech';
  export function createModel(url: string, logLevel?: number): Promise<VoskModel>;
}
