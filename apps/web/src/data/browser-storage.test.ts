/**
 * What the page keeps in the browser: which of it is a person's, what happens when the
 * browser refuses, and the one note that says so.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { readDraft, writeDraft } from '../features/chat/composer/drafts';
import { lastChannel, rememberChannel } from './last-channel';
import { dropStored, keepStored, loadStored, pendingKey } from '../realtime/pending-store';
import { installDom } from '../testing/dom';
import { memoryStorage } from '../testing/fakes';
import {
  browserStorage,
  claimFor,
  forgetPersonalData,
  isClaimedBy,
  PERSON_KEY,
  noteStorageFailure,
  rememberingStorage,
  resetStorageNotes,
  type ClientStorage,
} from './browser-storage';
import { PUSH_OWNER_KEY } from '../features/push/push';

installDom();
afterEach(resetStorageNotes);

const refusing = (): ClientStorage => ({
  getItem: (): string | null => {
    throw new Error('blocked');
  },
  setItem: (): void => {
    throw new Error('quota');
  },
  removeItem: (): void => {
    throw new Error('blocked');
  },
  key: (): string | null => {
    throw new Error('blocked');
  },
  get length(): number {
    throw new Error('blocked');
  },
});

const note = (): string | undefined => document.documentElement.dataset['storageFailed'];

describe('forgetting a person', () => {
  test('removes drafts, the last channel, unsent messages and whose push this browser’s is — every one, not every other one — and nothing of the device', () => {
    const storage = memoryStorage({
      'purlay.draft.a': '1',
      'purlay.draft.a.b': '2',
      'purlay.draft.c': '3',
      'purlay.lastChannel.w': 'c',
      'purlay.pending.u': '[]',
      // The ids a message of theirs took one after the other (#2660).
      'purlay.fresh.u': '[]',
      // A comment begun on a work item and not sent (r2 F4).
      'purlay.comment.u1.i1': '{"text":"words","picked":[]}',
      // A Weekly review's meeting note and discussed marks (G9.6 W1).
      'purlay.projects.review.u1.w1.2026-11-29.notes': '{"p1":"Ayşe is behind"}',
      'purlay.projects.review.u1.w1.2026-11-29.discussed': '["p1"]',
      // The next person to sign in here finds push off, not the last person's notices (D-126).
      [PUSH_OWNER_KEY]: 'u1',
      'purlay.theme': 'dark',
      'purlay.locale': 'tr',
    });
    forgetPersonalData(storage);
    expect(Object.keys(storage.data).sort()).toEqual(['purlay.locale', 'purlay.theme']);
  });

  // A session can end without this page signing out — elsewhere, by expiry, by revocation — and
  // then the next person to sign in here would find the last one's drafts (#694).
  test('a different person claiming the page forgets the last one first; the same person keeps theirs', () => {
    const storage = memoryStorage({
      [PERSON_KEY]: 'bob',
      'purlay.draft.c': "bob's words",
      'purlay.lastChannel.w': 'c',
      'purlay.theme': 'dark',
    });
    claimFor(storage, 'bob');
    expect(storage.data['purlay.draft.c']).toBe("bob's words");

    claimFor(storage, 'alice');
    expect(storage.data).toEqual({ [PERSON_KEY]: 'alice', 'purlay.theme': 'dark' });
  });

  test('a page nobody is recorded on hands nothing over: what it holds is forgotten first', () => {
    // A page from before the record, or one a sign-out forgot: what is there cannot be vouched for.
    const storage = memoryStorage({ 'purlay.draft.u0.c': 'words', 'purlay.theme': 'dark' });
    claimFor(storage, 'alice');
    expect(storage.data).toEqual({ [PERSON_KEY]: 'alice', 'purlay.theme': 'dark' });
  });

  test('signing out forgets whose the page was, so nothing written after it is kept', () => {
    const storage = memoryStorage({ [PERSON_KEY]: 'alice', 'purlay.draft.alice.c': 'words' });
    forgetPersonalData(storage);
    expect(storage.data).toEqual({});
    expect(isClaimedBy(storage, 'alice')).toBe(false);
  });

  test('a forget that does not finish leaves the record as it was, and the next claim tries again', () => {
    const data = new Map<string, string>([
      [PERSON_KEY, 'bob'],
      ['purlay.draft.bob.c', "bob's"],
    ]);
    let refuse = true;
    const storage: ClientStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value): void => {
        data.set(key, value);
      },
      removeItem: (key): void => {
        if (refuse) throw new Error('blocked');
        data.delete(key);
      },
      key: (index) => [...data.keys()][index] ?? null,
      get length(): number {
        return data.size;
      },
    };
    claimFor(storage, 'alice');
    expect(data.get(PERSON_KEY)).toBe('bob');
    expect(isClaimedBy(storage, 'alice')).toBe(false);
    refuse = false;
    claimFor(storage, 'alice');
    expect(Object.fromEntries(data)).toEqual({ [PERSON_KEY]: 'alice' });
  });

  test('a claim on storage that refuses does not throw, and leaves a note', () => {
    expect(() => {
      claimFor(refusing(), 'alice');
    }).not.toThrow();
    expect(note()).toContain('claim');
  });

  test('is not stopped by storage that refuses, and leaves a note', () => {
    forgetPersonalData(refusing());
    forgetPersonalData(null);
    expect(note()).toBe('forget');
  });
});

describe("the browser's storage", () => {
  test("is the page's, or none and a note when reading the property itself throws", () => {
    expect(browserStorage()).toBe(window.localStorage);
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      expect(browserStorage()).toBeNull();
      expect(note()).toBe('unavailable');
    } finally {
      if (original !== undefined) Object.defineProperty(window, 'localStorage', original);
    }
  });

  test('a remembering store is a store that forgets when the property throws, so the page still draws', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      const store = rememberingStorage();
      store.setItem('purlay.theme', 'dark');
      expect(store.getItem('purlay.theme')).toBeNull();
    } finally {
      if (original !== undefined) Object.defineProperty(window, 'localStorage', original);
    }
  });
});

describe('the note that storage failed', () => {
  test('is left once per kind of failure, and lists them all', () => {
    noteStorageFailure('draft-write');
    noteStorageFailure('draft-write');
    noteStorageFailure('pending-read');
    expect(note()).toBe('draft-write pending-read');
  });

  test('is left by each place that keeps something, and none of them throws', () => {
    expect(readDraft(refusing(), 'k')).toBe('');
    writeDraft(refusing(), 'k', 'text', '');
    expect(loadStored(refusing(), 'u')).toEqual([]);
    keepStored(refusing(), 'u', {
      id: '01a12088-d200-7348-8241-dfbba0e7cffa',
      channelId: 'c',
      parentId: null,
      content: 'text',
      createdAt: '2026-10-09T12:00:00.000Z',
    });
    dropStored(refusing(), 'u', '01a12088-d200-7348-8241-dfbba0e7cffa');
    expect(note()).toBe('draft-read draft-write pending-read pending-write');
  });

  test('the last channel is read and written through the page, and its failures are noted', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { configurable: true, get: refusing });
    try {
      rememberChannel('w', 'c');
      expect(lastChannel('w')).toBeNull();
      expect(note()).toBe('last-channel-write last-channel-read');
    } finally {
      if (original !== undefined) Object.defineProperty(window, 'localStorage', original);
    }
  });
});

describe('unsent messages in storage', () => {
  const stored = {
    id: '01a12088-d200-7348-8241-dfbba0e7cffa',
    channelId: '00000000-0000-4000-8000-0000000000c1',
    parentId: null,
    content: 'hello',
    createdAt: '2026-10-09T12:00:00.000Z',
  };

  const entry = (id: string): string => `${pendingKey('u')}.${id}`;

  test('only what this wrote is read back, from an entry of its own as from an older page’s list', () => {
    const other = '01a12088-d200-7348-8241-dfbba0e7cffb';
    const storage = memoryStorage({
      [entry(stored.id)]: JSON.stringify(stored),
      [entry(other)]: JSON.stringify(stored),
      [entry('01a12088-d200-7348-8241-dfbba0e7cffc')]: '{broken',
      [`${pendingKey('u2')}.${stored.id}`]: JSON.stringify({
        ...stored,
        content: 'another person',
      }),
    });
    expect(loadStored(storage, 'u')).toEqual([stored]);
  });

  test('an older page’s list is found, and each of its messages then has an entry of its own', () => {
    const second = { ...stored, id: '01a12088-d200-7348-8241-dfbba0e7cffb', content: 'again' };
    const storage = memoryStorage({ [pendingKey('u')]: JSON.stringify([stored, second]) });
    expect(loadStored(storage, 'u')).toEqual([stored, second]);
    expect(Object.keys(storage.data).sort()).toEqual([entry(stored.id), entry(second.id)]);
    expect(loadStored(storage, 'u')).toEqual([stored, second]);
  });

  test('a storage that is full takes nothing from what was kept, and an older list is found all the same', () => {
    const kept = memoryStorage({ [entry(stored.id)]: JSON.stringify(stored) });
    const older = memoryStorage({ [pendingKey('u')]: JSON.stringify([stored]) });
    const full = (storage: ReturnType<typeof memoryStorage>): typeof storage => ({
      ...storage,
      get length(): number {
        return storage.length;
      },
      setItem: (): void => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    keepStored(full(kept), 'u', { ...stored, id: '01a12088-d200-7348-8241-dfbba0e7cffb' });
    expect(loadStored(kept, 'u')).toEqual([stored]);
    expect(loadStored(full(older), 'u')).toEqual([stored]);
    expect(Object.keys(older.data)).toEqual([pendingKey('u')]);
    expect(note()).toBe('pending-write');
  });

  test('fifty are kept, the newest, whichever tab wrote them', () => {
    const storage = memoryStorage();
    const id = (n: number): string =>
      `01a12088-d200-7348-8241-dfbba0e7c${String(n).padStart(3, '0')}`;
    for (let n = 0; n < 51; n += 1) keepStored(storage, 'u', { ...stored, id: id(n) });
    const kept = loadStored(storage, 'u').map((message) => message.id);
    expect([kept.length, kept[0], kept[49]]).toEqual([50, id(1), id(50)]);
  });

  test('only what this wrote is read back: junk, other shapes and empty text are ignored', () => {
    const storage = memoryStorage({
      [pendingKey('u')]: JSON.stringify([
        stored,
        { ...stored, id: 'not-an-id' },
        { ...stored, content: '' },
        { ...stored, parentId: 5 },
        'a string',
        null,
      ]),
    });
    expect(loadStored(storage, 'u')).toEqual([stored]);
    storage.setItem(pendingKey('v'), '{"not":"a list"}');
    expect(loadStored(storage, 'v')).toEqual([]);
    storage.setItem(pendingKey('w'), '{broken');
    expect(loadStored(storage, 'w')).toEqual([]);
    expect(note()).toBe('pending-read');
  });

  test('the character budget keeps the newest and drops the oldest', () => {
    const storage = memoryStorage();
    const big = 'x'.repeat(120_000);
    keepStored(storage, 'u', {
      ...stored,
      id: '01a12088-d200-7348-8241-dfbba0e7cf01',
      content: big,
    });
    keepStored(storage, 'u', {
      ...stored,
      id: '01a12088-d200-7348-8241-dfbba0e7cf02',
      content: big,
    });
    const kept = loadStored(storage, 'u');
    expect(kept.map((m) => m.id)).toEqual(['01a12088-d200-7348-8241-dfbba0e7cf02']);
  });

  test('a message that is forgotten leaves nothing behind', () => {
    const storage = memoryStorage();
    keepStored(storage, 'u', stored);
    dropStored(storage, 'u', stored.id);
    expect(storage.data).toEqual({});
  });
});
