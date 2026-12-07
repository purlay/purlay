/**
 * The dashboard's load moment is played once per workspace in a session: what was marked is read back, a tab that reloads
 * (the memory gone, the storage kept) does not replay it, and a storage that refuses (a private window) leaves the memory to
 * remember it for this page, never an error.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { markMomentPlayed, momentPlayed } from './moment';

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

const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

const useStorage = (storage: object): void => {
  Object.defineProperty(globalThis, 'sessionStorage', { value: storage, configurable: true });
};

// The memory of played workspaces lives as long as the process: each test has workspaces of its own.
let sequence = 0;
const aWorkspace = (): string => `workspace-${String((sequence += 1))}`;

beforeEach(() => {
  useStorage(new MemoryStorage());
});

afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(globalThis, 'sessionStorage');
  else Object.defineProperty(globalThis, 'sessionStorage', original);
});

describe('the dashboard’s load moment', () => {
  test('has not played until it is marked, and then it has, for that workspace alone', () => {
    const played = aWorkspace();
    const other = aWorkspace();
    expect(momentPlayed(played)).toBe(false);
    markMomentPlayed(played);
    expect(momentPlayed(played)).toBe(true);
    expect(momentPlayed(other)).toBe(false);
  });

  test('is kept in the tab’s session storage, so a reload of the tab does not replay it', () => {
    const storage = new MemoryStorage();
    useStorage(storage);
    const reloaded = aWorkspace();
    markMomentPlayed(reloaded);
    expect([...storage.items.values()]).toEqual(['1']);
    // A new page: nothing in memory, the storage of the tab still says it played.
    const [key] = [...storage.items.keys()];
    const sibling = aWorkspace();
    storage.setItem((key ?? '').replace(reloaded, sibling), '1');
    expect(momentPlayed(sibling)).toBe(true);
  });

  test('a storage that refuses is read as not played, and marking never throws: the memory keeps it for this page', () => {
    useStorage(new RefusingStorage());
    const here = aWorkspace();
    expect(momentPlayed(here)).toBe(false);
    expect(() => {
      markMomentPlayed(here);
    }).not.toThrow();
    expect(momentPlayed(here)).toBe(true);
    expect(momentPlayed(aWorkspace())).toBe(false);
  });
});
