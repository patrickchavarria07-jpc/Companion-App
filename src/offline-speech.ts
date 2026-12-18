/** Minimal typed surface for vosk-browser's worker-backed WASM recognizer. */
export interface VoskEvent<T> { result: T }
export interface VoskRecognizer {
  on(event: 'result', listener: (event: VoskEvent<{ text: string }>) => void): void;
  on(event: 'partialresult', listener: (event: VoskEvent<{ partial: string }>) => void): void;
  acceptWaveform(buffer: AudioBuffer): void;
  remove(): Promise<unknown>;
}
export interface VoskModel {
  KaldiRecognizer: new (sampleRate?: number) => VoskRecognizer;
  terminate(): Promise<unknown>;
}

const databaseName = 'agila-offline-speech';
const storeName = 'models';
const modelKey = 'vosk-model';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local model storage.'));
  });
}

export async function saveOfflineModel(blob: Blob): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction(storeName, 'readwrite').objectStore(storeName).put(blob, modelKey);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('Could not save the speech model.'));
    });
  } finally { db.close(); }
}

export async function loadOfflineModelBlob(): Promise<Blob | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(modelKey);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error('Could not read the saved speech model.'));
    });
  } finally { db.close(); }
}

export async function createOfflineModel(blob: Blob): Promise<VoskModel> {
  const { createModel } = await import('@lichess-org/vosk-browser');
  const url = URL.createObjectURL(blob);
  try {
    return await createModel(url) as VoskModel;
  } finally {
    URL.revokeObjectURL(url);
  }
}
