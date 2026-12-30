/**
 * A form for something new that keeps what was begun in it (#2483): only the fields it names, under one id until it is made, and
 * what was written while it was being made is the next one's, never lost and never sent under the id of the one that is there.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { pageIsFor, personLeft } from '../lib/page-person';
import { installDom } from '../testing/dom';
import { begunDraft, useBegunDraft, type BegunDraft, type MakingDraft } from './use-begun-draft';

installDom();

interface Idea {
  readonly kind: 'idea' | 'bug';
  readonly title: string;
  readonly note: string;
  readonly secret: string;
  readonly parts: readonly { readonly id: string; readonly name: string }[];
}

const EMPTY: Idea = { kind: 'idea', title: '', note: '', secret: '', parts: [] };
const IDEA = begunDraft<Idea>({ keeps: ['kind', 'title', 'note', 'parts'], choices: ['kind'] });

const open = ({ userId = 'ayse', about = 'w1', empty = EMPTY } = {}): {
  readonly at: () => BegunDraft<Idea>;
  readonly change: (patch: Partial<Idea>) => void;
  readonly press: () => MakingDraft<Idea>;
  readonly close: () => void;
} => {
  const view = renderHook(() => useBegunDraft(IDEA, { userId, about, empty }));
  return {
    at: () => view.result.current,
    change: (patch): void => {
      act(() => {
        view.result.current.change(patch);
      });
    },
    press: () => view.result.current.press(),
    close: view.unmount,
  };
};

beforeEach(() => {
  personLeft();
});

describe('something new closed before it was made', () => {
  test('opens as it was left, under the same id, and says so', () => {
    const first = open();
    expect(first.at().back).toBe(false);
    first.change({ title: 'Iğdır', kind: 'bug' });
    const { id } = first.press();
    first.close();
    const again = open();
    expect([again.at().back, again.at().draft]).toEqual([
      true,
      { ...EMPTY, title: 'Iğdır', kind: 'bug' },
    ]);
    expect(again.press().id).toBe(id);
  });

  test('keeps only the fields it names: a secret is gone with the form', () => {
    const first = open();
    first.change({ title: 'Depo', secret: 'whsec_1' });
    expect(first.at().draft.secret).toBe('whsec_1');
    first.close();
    expect(JSON.stringify(IDEA.words.read('ayse', 'w1'))).not.toContain('whsec_1');
    expect(open().at().draft.secret).toBe('');
  });

  test('is no draft with a choice, blanks or a secret alone', () => {
    const first = open();
    first.change({ kind: 'bug', title: '  ', secret: 'whsec_1' });
    first.close();
    expect(open().at().back).toBe(false);
  });

  test('is a draft by what the form calls typed, where a blank row is none', () => {
    const form = begunDraft<Idea>({
      keeps: ['parts'],
      typed: ({ parts = [] }) => parts.some((part) => part.name !== ''),
    });
    const view = renderHook(() =>
      useBegunDraft(form, { userId: 'ayse', about: 'w1', empty: EMPTY }),
    );
    const put = (name: string): void => {
      act(() => {
        view.result.current.change({ parts: [{ id: 'a', name }] });
      });
    };
    put('');
    expect(form.words.read('ayse', 'w1')).toBeUndefined();
    put('Raf');
    expect(form.words.read('ayse', 'w1')?.id).toBe(view.result.current.id);
  });

  test('takes what it opens with from today where the person changed nothing', () => {
    const first = open({ empty: { ...EMPTY, note: 'dün' } });
    first.change({ title: 'Depo' });
    first.close();
    expect(open({ empty: { ...EMPTY, note: 'bugün' } }).at().draft.note).toBe('bugün');
  });

  test('is nobody else’s, nor another place’s, and gone once another person signed in', () => {
    pageIsFor('ayse');
    const first = open();
    first.change({ title: 'Depo' });
    first.close();
    expect(open({ userId: 'mehmet' }).at().back).toBe(false);
    expect(open({ about: 'w2' }).at().back).toBe(false);
    pageIsFor('mehmet');
    pageIsFor('ayse');
    expect(open().at().back).toBe(false);
  });

  test('Clear empties it and leaves the choice; done lets it go', () => {
    const first = open();
    first.change({ title: 'Depo', kind: 'bug' });
    first.close();
    const again = open();
    act(() => {
      again.at().clear();
    });
    expect([again.at().back, again.at().draft]).toEqual([false, { ...EMPTY, kind: 'bug' }]);
    again.change({ title: 'Raf' });
    again.at().done();
    again.close();
    expect(open().at().back).toBe(false);
  });
});

describe('something new that was made', () => {
  test('ends what it was made from; the form shows it until it closes', () => {
    const form = open();
    form.change({ title: 'Depo', note: 'Raf' });
    const making = form.press();
    act(() => {
      making.made();
    });
    expect(form.at().draft).toEqual({ ...EMPTY, title: 'Depo', note: 'Raf' });
    form.close();
    expect(open().at().back).toBe(false);
  });

  test('leaves what was written since the press to the next one, under another id', () => {
    const form = open();
    form.change({ title: 'Depo', note: 'Raf' });
    const making = form.press();
    form.change({ note: 'Raf ve kutu' });
    act(() => {
      making.made();
    });
    expect(form.at().draft.note).toBe('Raf ve kutu');
    form.change({ note: 'Raf ve kutular' });
    form.close();
    const next = open();
    expect(next.at().draft).toEqual({ ...EMPTY, note: 'Raf ve kutular' });
    expect(next.press().id).not.toBe(making.id);
  });

  test('starts the next one where the form stays: empty, the same choice, another id', () => {
    const form = open();
    form.change({ title: 'Depo', kind: 'bug' });
    const making = form.press();
    act(() => {
      making.made({ next: true });
    });
    expect(form.at().draft).toEqual({ ...EMPTY, kind: 'bug' });
    expect(form.press().id).not.toBe(making.id);
  });

  test('after the form was closed, still ends the words, and only those it was made from', () => {
    const form = open();
    form.change({ title: 'Depo', note: 'Raf' });
    const making = form.press();
    form.close();
    const again = open();
    again.change({ note: 'Raf ve kutu' });
    act(() => {
      making.made();
    });
    // Opened again while it was being made, that form starts the next one too, never sent under the id that is taken.
    expect(again.at().draft).toEqual({ ...EMPTY, note: 'Raf ve kutu' });
    expect(again.press().id).not.toBe(making.id);
    again.close();
    expect(open().at().draft).toEqual({ ...EMPTY, note: 'Raf ve kutu' });
  });

  test('touches no draft begun after it was let go', () => {
    const form = open();
    form.change({ title: 'Depo' });
    const making = form.press();
    form.at().done();
    form.close();
    const other = open();
    other.change({ title: 'Depo' });
    act(() => {
      making.made();
    });
    expect(other.at().draft.title).toBe('Depo');
  });

  test('what was not kept is asked for until it is typed again, though another field was written meanwhile', () => {
    const form = begunDraft<Idea>({
      keeps: ['title', 'parts'],
      mayKeep: (name, value) => name !== 'title' || value !== 'gizli',
    });
    const opening = (): ReturnType<typeof renderHook<BegunDraft<Idea>, unknown>> =>
      renderHook(() => useBegunDraft(form, { userId: 'ayse', about: 'w1', empty: EMPTY }));
    const patches: readonly Partial<Idea>[] = [
      { title: 'gizli' },
      { parts: [{ id: 'a', name: 'Raf' }] },
    ];
    for (const patch of patches) {
      const view = opening();
      act(() => {
        view.result.current.change(patch);
      });
      view.unmount();
    }
    expect(opening().result.current.notKept).toEqual(['title']);
  });

  test('gives what has ids of its own new ones for the next', () => {
    const form = begunDraft<Idea>({
      keeps: ['title', 'parts'],
      renewed: (fields) => ({
        ...fields,
        ...(fields.parts === undefined
          ? {}
          : { parts: fields.parts.map((part) => ({ ...part, id: `${part.id}-yeni` })) }),
      }),
    });
    const view = renderHook(() =>
      useBegunDraft(form, { userId: 'ayse', about: 'w1', empty: EMPTY }),
    );
    const parts = [{ id: 'a', name: 'Raf' }];
    act(() => {
      view.result.current.change({ title: 'Depo', parts });
    });
    const making = view.result.current.press();
    act(() => {
      view.result.current.change({ parts: [...parts, { id: 'b', name: 'Kutu' }] });
    });
    act(() => {
      making.made();
    });
    view.unmount();
    expect(form.words.read('ayse', 'w1')?.fields).toEqual({
      parts: [
        { id: 'a-yeni', name: 'Raf' },
        { id: 'b-yeni', name: 'Kutu' },
      ],
    });
  });
});
