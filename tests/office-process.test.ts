import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

class MockUtilityProcess extends EventEmitter {
  killed = false;
  pid: number | undefined;
  posted: unknown[] = [];
  spawn() {
    this.pid = 123;
    this.emit('spawn');
  }
  postMessage(message: unknown) { this.posted.push(message); }
  kill() {
    this.killed = true;
    return true;
  }
}

const state = vi.hoisted(() => ({ current: null as MockUtilityProcess | null }));

vi.mock('electron', () => ({
  utilityProcess: {
    fork: () => {
      const child = new MockUtilityProcess();
      state.current = child;
      return child;
    },
  },
}));

const { readOfficeInUtilityProcess } = await import('../electron/office-process');

beforeEach(() => { state.current = null; });

describe('readOfficeInUtilityProcess', () => {
  it('posts bytes and extension on spawn, resolves worker text, and kills the child process', async () => {
    const promise = readOfficeInUtilityProcess(new Uint8Array([1, 2, 3]), '.docx');
    const child = state.current!;
    child.spawn();
    expect(child.posted).toHaveLength(1);
    expect(child.posted[0]).toEqual({ bytes: new Uint8Array([1, 2, 3]), extension: '.docx' });
    child.emit('message', { ok: true, text: 'Extracted text' });
    await expect(promise).resolves.toBe('Extracted text');
    expect(child.killed).toBe(true);
  });

  it('rejects with the worker error message when extraction fails', async () => {
    const promise = readOfficeInUtilityProcess(new Uint8Array([1]), '.xlsx');
    const child = state.current!;
    child.spawn();
    child.emit('message', { ok: false, message: 'No readable text found.' });
    await expect(promise).rejects.toThrow('No readable text found.');
    expect(child.killed).toBe(true);
  });

  it('kills the worker immediately when aborted via AbortSignal', async () => {
    const controller = new AbortController();
    const promise = readOfficeInUtilityProcess(new Uint8Array([1]), '.docx', controller.signal);
    const child = state.current!;
    child.spawn();
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(child.killed).toBe(true);
  });

  it('kills the worker and rejects when extraction times out', async () => {
    const promise = readOfficeInUtilityProcess(new Uint8Array([1]), '.docx', undefined, 25);
    const child = state.current!;
    child.spawn();
    await expect(promise).rejects.toThrow('took too long');
    expect(child.killed).toBe(true);
  });
});
