/**
 * The dashboard's per-device memory: a choice written is the choice read back, nothing written reads as the default, and a
 * storage that refuses (a private window) or holds something that is not JSON leaves the page on its defaults, never broken.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readStored, writeStored } from './stored';

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

class RefusingStorage {
  getItem(): string | null {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  }
  setItem(): void {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  }
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

const useStorage = (storage: object): void => {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
};

afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
  else Object.defineProperty(globalThis, 'localStorage', original);
});

describe('a storage that keeps what it is given', () => {
  let storage: MemoryStorage;
  beforeEach(() => {
    storage = new MemoryStorage();
    useStorage(storage);
  });

  test('a remembered choice reads back as it was written', () => {
    writeStored('purlay.dashboard.hidden', ['heat', 'burn']);
    expect(storage.items.get('purlay.dashboard.hidden')).toBe('["heat","burn"]');
    expect(readStored<string[]>('purlay.dashboard.hidden', [])).toEqual(['heat', 'burn']);
  });

  test('notes with Turkish letters survive the round trip', () => {
    writeStored('purlay.dashboard.notes', { w1: 'Şube açılışı ertelendi, İzmir önce' });
    expect(readStored('purlay.dashboard.notes', {})).toEqual({
      w1: 'Şube açılışı ertelendi, İzmir önce',
    });
  });

  test('nothing remembered reads as the default', () => {
    expect(readStored('purlay.overview.view', 'dashboard')).toBe('dashboard');
  });

  test('a stored false is a choice, not a missing one', () => {
    writeStored('purlay.hint.dismissed', false);
    expect(readStored('purlay.hint.dismissed', true)).toBe(false);
  });

  test('a value that is not JSON (written by hand or an older build) reads as the default', () => {
    storage.items.set('purlay.dashboard.hidden', '{not json');
    expect(readStored<string[]>('purlay.dashboard.hidden', ['fallback'])).toEqual(['fallback']);
  });
});

describe('a storage that refuses (a private window)', () => {
  beforeEach(() => {
    useStorage(new RefusingStorage());
  });

  test('reading gives the default instead of throwing', () => {
    expect(readStored('purlay.overview.view', 'dashboard')).toBe('dashboard');
  });

  test('writing is dropped quietly, so the page goes on with the choice for this visit only', () => {
    expect(() => {
      writeStored('purlay.overview.view', 'table');
    }).not.toThrow();
    expect(readStored('purlay.overview.view', 'dashboard')).toBe('dashboard');
  });
});

test('with no storage at all, reading gives the default and writing does nothing', () => {
  Reflect.deleteProperty(globalThis, 'localStorage');
  expect(readStored('purlay.overview.view', 'dashboard')).toBe('dashboard');
  expect(() => {
    writeStored('purlay.overview.view', 'table');
  }).not.toThrow();
});
