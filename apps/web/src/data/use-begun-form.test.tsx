/**
 * A form that keeps what was begun in it (#2483): only the fields it names, only what the person changed, each over the value it
 * was written over, so that a field changed meanwhile is known and one they left alone is the one saved now.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { pageIsFor, personLeft } from '../lib/page-person';
import { installDom } from '../testing/dom';
import { begunForm, useBegunForm, type BegunFields } from './use-begun-form';

installDom();

interface Hook {
  readonly name: string;
  readonly note: string;
  readonly secret: string;
  readonly days: readonly number[];
}

const HOOK = begunForm<Hook>(['name', 'note', 'days']);
const SAVED: Hook = { name: 'Depo', note: 'Eski', secret: '', days: [1, 2] };

const open = (
  now: Hook = SAVED,
  { userId = 'ayse', about = 'h1' } = {},
): {
  readonly at: () => BegunFields<Hook>;
  readonly nowIs: (next: Hook) => void;
  readonly close: () => void;
} => {
  const view = renderHook((saved: Hook) => useBegunForm(HOOK, { userId, about, now: saved }), {
    initialProps: now,
  });
  return { at: () => view.result.current, nowIs: view.rerender, close: view.unmount };
};

const change = (form: ReturnType<typeof open>, patch: Partial<Hook>): void => {
  act(() => {
    form.at().change(patch);
  });
};

beforeEach(() => {
  personLeft();
});

describe('a save the server took in part', () => {
  test('leaves the words, and what it made of a field is no news', () => {
    const form = open();
    change(form, { name: 'Depo 2', days: [2] });
    const sending = form.at().press()(SAVED);
    const half: Hook = { ...SAVED, days: [2, 9] };
    act(() => {
      sending.partly(half);
    });
    form.nowIs(half);
    expect(form.at().changes).toEqual({ name: 'Depo 2', days: [2] });
    expect(form.at().meanwhile).toEqual([]);
    form.close();
    expect(open(half).at().meanwhile).toEqual([]);
  });
});

describe('a form closed with something typed in it', () => {
  test('opens as it was left, says so, and Clear shows what is saved', () => {
    const first = open();
    expect([first.at().back, first.at().changes]).toEqual([false, {}]);
    change(first, { name: 'Depo 2', days: [3] });
    first.close();

    const again = open();
    expect(again.at().back).toBe(true);
    expect(again.at().values).toEqual({ ...SAVED, name: 'Depo 2', days: [3] });
    expect(again.at().changes).toEqual({ name: 'Depo 2', days: [3] });
    act(() => {
      again.at().clear(['days']);
    });
    expect([again.at().back, again.at().values.days]).toEqual([true, SAVED.days]);
    act(() => {
      again.at().clear();
    });
    expect([again.at().back, again.at().values]).toEqual([false, SAVED]);
    again.close();
    expect(open().at().back).toBe(false);
  });

  test('keeps only the fields it names: a secret works in the form and is gone with it', () => {
    const first = open();
    change(first, { name: 'Depo 2', secret: 'whsec_1' });
    expect(first.at().values.secret).toBe('whsec_1');
    first.close();
    expect(JSON.stringify(HOOK.words.read('ayse', 'h1'))).not.toContain('whsec_1');
    expect(open().at().changes).toEqual({ name: 'Depo 2' });
  });

  test('that names nothing keeps nothing', () => {
    const none = begunForm<Hook>([]);
    const view = renderHook(() => useBegunForm(none, { userId: 'ayse', about: 'h1', now: SAVED }));
    act(() => {
      view.result.current.change({ name: 'Depo 2' });
    });
    expect(view.result.current.values.name).toBe('Depo 2');
    expect(none.words.read('ayse', 'h1')).toBeUndefined();
  });

  test('is nobody else’s, nor another thing’s, and gone once another person signed in', () => {
    pageIsFor('ayse');
    const first = open();
    change(first, { name: 'Depo 2' });
    first.close();
    expect(open(SAVED, { userId: 'mehmet' }).at().back).toBe(false);
    expect(open(SAVED, { about: 'h2' }).at().back).toBe(false);
    pageIsFor('mehmet');
    pageIsFor('ayse');
    expect(open().at().back).toBe(false);
  });

  test('forgets a field emptied, or written back to what is saved', () => {
    const first = open();
    change(first, { name: '', note: 'Yeni' });
    expect(first.at().values.name).toBe('');
    change(first, { note: 'Eski' });
    first.close();
    expect(open().at().back).toBe(false);
  });

  test('forgets all of it once it is done', () => {
    const first = open();
    change(first, { name: 'Depo 2' });
    act(() => {
      first.at().done();
    });
    expect(first.at().values.name).toBe('Depo 2');
    first.close();
    expect(open().at().back).toBe(false);
  });
});

describe('what somebody else saved meanwhile', () => {
  test('is shown in a field the person left alone, and named in one they changed', () => {
    const first = open();
    change(first, { name: 'Depo 2' });
    change(first, { name: 'Depo 3' });
    first.close();
    const again = open({ ...SAVED, name: 'Ambar', note: 'Başkası' });
    expect(again.at().values).toEqual({ ...SAVED, name: 'Depo 3', note: 'Başkası' });
    expect(again.at().meanwhile).toEqual(['name']);
    expect(again.at().changes).toEqual({ name: 'Depo 3' });
  });

  test('is named while the form is open too, and is nothing where it is what the person wrote', () => {
    const form = open();
    change(form, { name: 'Depo 2' });
    form.nowIs({ ...SAVED, name: 'Ambar' });
    expect(form.at().meanwhile).toEqual(['name']);
    form.nowIs({ ...SAVED, name: 'Depo 2' });
    expect([form.at().meanwhile, form.at().changes]).toEqual([[], {}]);
  });

  test('taken back, a save painted before its answer leaves the person’s words', () => {
    const first = open();
    change(first, { name: 'Depo 2' });
    first.close();
    const again = open({ ...SAVED, name: 'Depo 2' });
    expect(again.at().back).toBe(false);
    again.nowIs(SAVED);
    expect(again.at().values.name).toBe('Depo 2');
  });

  test('is not one’s own save on its way, nor once it is answered, nor on opening again', () => {
    const first = open();
    change(first, { name: 'Depo 2' });
    first.close();
    // Painted before its answer, and written over again.
    const again = open({ ...SAVED, name: 'Depo 2' });
    change(again, { name: 'Depo 23' });
    expect(again.at().meanwhile).toEqual([]);
    // Refused, what is saved is the first again: no news either.
    again.nowIs(SAVED);
    expect([again.at().meanwhile, again.at().values.name]).toEqual([[], 'Depo 23']);
    again.nowIs({ ...SAVED, name: 'Depo 2' });
    again.close();
    expect(open({ ...SAVED, name: 'Depo 2' }).at().meanwhile).toEqual([]);
    expect(open({ ...SAVED, name: 'Ambar' }).at().meanwhile).toEqual(['name']);
  });

  test('a letter typed and taken back over a save on its way keeps the words if it is refused', () => {
    const first = open();
    change(first, { name: 'Depo 2' });
    first.close();
    const again = open({ ...SAVED, name: 'Depo 2' });
    change(again, { name: 'Depo 2x' });
    change(again, { name: 'Depo 2' });
    again.nowIs(SAVED);
    expect(again.at().changes).toEqual({ name: 'Depo 2' });
    again.close();
    expect(open().at().values.name).toBe('Depo 2');
  });
});

describe('a save the server took', () => {
  /** A list two people add to: what the person added goes after what is saved now. */
  const ADDS = begunForm<Hook>(['name', 'note', 'days'], {
    days: {
      lay: (over, mine, now) => [...now, ...mine.filter((day) => !over.includes(day))],
      adopt: (mine) => mine,
    },
  });
  const openAdds = (now: Hook = SAVED): ReturnType<typeof open> => {
    const view = renderHook(
      (saved: Hook) => useBegunForm(ADDS, { userId: 'ayse', about: 'h1', now: saved }),
      { initialProps: now },
    );
    return { at: () => view.result.current, nowIs: view.rerender, close: view.unmount };
  };
  const THEIRS: Hook = { ...SAVED, note: 'Başkası', days: [1, 2, 7] };
  const TAKEN: Hook = { ...THEIRS, name: 'Depo 2', days: [1, 2, 7, 9] };

  test('ends what it was made from, though what was sent is not what was kept', () => {
    const form = openAdds();
    change(form, { name: 'Depo 2', days: [1, 2, 9] });
    const sending = form.at().press()(THEIRS);
    expect(sending.changes).toEqual({ name: 'Depo 2', days: [1, 2, 7, 9] });
    form.nowIs(TAKEN);
    act(() => {
      sending.saved(['name', 'days'], TAKEN);
    });
    expect([form.at().changes, form.at().values]).toEqual([{}, TAKEN]);
    form.close();
    const again = openAdds(TAKEN);
    expect([again.at().back, again.at().changes, again.at().values]).toEqual([false, {}, TAKEN]);
  });

  test('ends a change somebody else had made too, which was not sent', () => {
    const form = openAdds();
    change(form, { name: 'Depo 2', note: 'Yeni' });
    const sending = form.at().press()({ ...SAVED, note: 'Yeni' });
    expect(sending.changes).toEqual({ name: 'Depo 2' });
    act(() => {
      sending.saved(['name', 'note', 'days'], { ...SAVED, name: 'Depo 2', note: 'Yeni' });
    });
    form.close();
    expect(openAdds({ ...SAVED, name: 'Depo 2', note: 'Üçüncü' }).at().back).toBe(false);
  });

  test('leaves only what was written after the press, here and for the next opening', () => {
    const form = openAdds();
    change(form, { name: 'Depo 2', days: [1, 2, 9] });
    const against = form.at().press();
    change(form, { days: [1, 2, 9, 10] });
    const sending = against(THEIRS);
    expect(sending.changes.days).toEqual([1, 2, 7, 9]);
    form.nowIs(TAKEN);
    act(() => {
      sending.saved(['name', 'days'], TAKEN);
    });
    expect(form.at().changes).toEqual({ days: [1, 2, 7, 9, 10] });
    form.close();
    expect(openAdds(TAKEN).at().changes).toEqual({ days: [1, 2, 7, 9, 10] });
  });

  test('leaves a field put back to what was saved before it, in the form and in one opened since', () => {
    for (const reopened of [false, true]) {
      const first = open();
      change(first, { name: 'Depo 2', note: 'Yeni' });
      const sending = first.at().press()(SAVED);
      if (reopened) first.close();
      const form = reopened ? open() : first;
      change(form, { name: 'Depo' });
      const taken: Hook = { ...SAVED, name: 'Depo 2', note: 'Yeni' };
      act(() => {
        sending.saved(['name', 'note'], taken);
      });
      form.nowIs(taken);
      if (!reopened) expect(form.at().changes).toEqual({ name: 'Depo' });
      form.close();

      const next = open(taken);
      expect(next.at().changes).toEqual({ name: 'Depo' });
      expect(next.at().meanwhile).toEqual([]);
      act(() => {
        next.at().clear();
      });
      next.close();
    }
  });

  for (const isPainted of [false, true])
    test(`refused${isPainted ? ', painted before its answer' : ''}, a field put back to what it was is no change, whatever somebody else saves since`, () => {
      const form = open();
      change(form, { name: 'Depo 2' });
      act(() => {
        form.at().press()(SAVED);
      });
      if (isPainted) form.nowIs({ ...SAVED, name: 'Depo 2' });
      change(form, { name: 'Depo' });
      expect(form.at().values.name).toBe('Depo');
      form.nowIs(SAVED);
      expect(form.at().changes).toEqual({});
      const theirs = { ...SAVED, name: 'Ambar' };
      form.nowIs(theirs);
      expect(form.at().changes).toEqual({});
      form.close();
      const next = open(theirs);
      expect(next.at().back).toBe(false);
      change(next, { note: 'Yeni' });
      expect(next.at().changes).toEqual({ note: 'Yeni' });
    });

  test('refused, it leaves everything', () => {
    const form = openAdds();
    change(form, { name: 'Depo 2', days: [1, 2, 9] });
    form.at().press()(THEIRS);
    form.close();
    expect(openAdds(THEIRS).at().changes).toEqual({ name: 'Depo 2', days: [1, 2, 7, 9] });
  });
});
