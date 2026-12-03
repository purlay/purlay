/**
 * A comment begun on a work item and not sent, kept in the browser per person and item: what storage holds is read as a
 * draft only when it is one, nothing is written for a page that is no longer the person's, and storage that refuses is
 * the page's own copy instead.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { PERSON_KEY, type ClientStorage } from '../../data/browser-storage';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { forgetUnsavedCommentDrafts, readCommentDraft, writeCommentDraft } from './comment-drafts';

installDom();

afterEach(() => {
  forgetUnsavedCommentDrafts();
});

const DRAFT = { text: 'Işıl, bak @Çağla Demir', picked: [{ id: 'u2', name: 'Çağla Demir' }] };

describe('a kept comment', () => {
  test('is written for the person the page is, read back whole, and forgotten when sent', () => {
    const storage = memoryStorage({ [PERSON_KEY]: 'u1' });
    writeCommentDraft(storage, 'u1', 'i1', DRAFT);
    expect(storage.data['purlay.comment.u1.i1']).toBeDefined();
    expect(readCommentDraft(storage, 'u1', 'i1')).toEqual(DRAFT);
    expect(readCommentDraft(storage, 'u2', 'i1')).toBeUndefined();
    writeCommentDraft(storage, 'u1', 'i1', null);
    expect(storage.data['purlay.comment.u1.i1']).toBeUndefined();
  });

  test('is not written once the page is not the person’s: signed out, or somebody else signed in', () => {
    for (const owner of [undefined, 'u2']) {
      const storage = memoryStorage(owner === undefined ? {} : { [PERSON_KEY]: owner });
      writeCommentDraft(storage, 'u1', 'i1', DRAFT);
      expect(Object.keys(storage.data).filter((key) => key.startsWith('purlay.comment.'))).toEqual(
        [],
      );
      expect(readCommentDraft(storage, 'u1', 'i1')).toBeUndefined();
    }
  });

  test('that is not a draft is no draft: broken words, the wrong shape, an empty text, a bad person', () => {
    for (const stored of [
      '{not json',
      'null',
      '"words"',
      '{"text":3,"picked":[]}',
      '{"text":"","picked":[]}',
      '{"text":"a"}',
      '{"text":"a","picked":[{"id":1,"name":"x"}]}',
      '{"text":"a","picked":[null]}',
    ]) {
      const storage = memoryStorage({ 'purlay.comment.u1.i1': stored });
      expect(readCommentDraft(storage, 'u1', 'i1')).toBeUndefined();
    }
  });

  test('storage that refuses keeps it for the page’s life, and says so once on the page', () => {
    const refusing: ClientStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      key: () => null,
      length: 0,
    };
    writeCommentDraft(refusing, 'u1', 'i1', DRAFT);
    expect(readCommentDraft(refusing, 'u1', 'i1')).toEqual(DRAFT);
    expect(document.documentElement.dataset['storageFailed']).toContain('comment-draft-write');
    expect(document.documentElement.dataset['storageFailed']).toContain('comment-draft-read');
    writeCommentDraft(refusing, 'u1', 'i1', null);
    expect(readCommentDraft(refusing, 'u1', 'i1')).toBeUndefined();
  });

  test('with no storage at all it is the page’s own copy', () => {
    writeCommentDraft(null, 'u1', 'i1', DRAFT);
    expect(readCommentDraft(null, 'u1', 'i1')).toEqual(DRAFT);
    writeCommentDraft(null, 'u1', 'i1', null);
    expect(readCommentDraft(null, 'u1', 'i1')).toBeUndefined();
  });
});
