/**
 * A form whose words are lost only when the person asks (#2483): Cancel, or an emptied field. Closed any other way, by a press
 * outside, Escape, a toast, Back or another page, it opens again as it was left, for the page's life (`begun-words.ts`).
 *
 * Only what the person changed is kept, field by field, each with what it was written over. So a field they did not touch is
 * always the one saved now, and one that somebody else changed meanwhile is known (`meanwhile`) and can be said before a save
 * puts theirs in its place. What the person's own save made of a field is no news.
 */
import { useRef, useState } from 'react';
import { begunOnPage, type BegunWords } from './begun-words';

type FieldOf<Fields> = keyof Fields & string;

/** A field the person changed. */
interface Written<Value> {
  readonly mine: Value;
  /** What was saved as they last wrote it: what a list's change is told from. */
  readonly over: Value;
  /** Every saved value that is no news to them: the one they began over, and each their own saves made. */
  readonly known: readonly Value[];
}

type Changed<Fields> = {
  readonly [Name in FieldOf<Fields>]?: Written<Fields[Name]>;
};

/** How a field that is a list takes a change of the person's and one of somebody else's together. */
export interface ListField<Value> {
  /** `mine`, written over `over`, laid on what is saved now. */
  readonly lay: (over: Value, mine: Value, now: Value) => Value;
  /** What was written on since `sent` was, its entries known as the server `saved` them. */
  readonly adopt: (mine: Value, sent: Value, saved: Value) => Value;
}

type Lists<Fields> = { readonly [Name in FieldOf<Fields>]?: ListField<Fields[Name]> };

export interface BegunForm<Fields> {
  readonly keeps: readonly FieldOf<Fields>[];
  readonly lists: Lists<Fields>;
  readonly words: BegunWords<Changed<Fields>>;
}

/**
 * A form's keeping, made once beside the form. `keeps` names the fields that may be kept; one it does not name works as any
 * field and is gone with the form. **A password, a token, a webhook's secret or address, a code is never named here.**
 */
export const begunForm = <Fields extends object>(
  keeps: readonly FieldOf<Fields>[],
  lists: Lists<Fields> = {},
): BegunForm<Fields> => ({ keeps, lists, words: begunOnPage<Changed<Fields>>() });

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const namesOf = <Fields>(fields: Changed<Fields> | Partial<Fields>): readonly FieldOf<Fields>[] =>
  Object.keys(fields) as FieldOf<Fields>[];

const without = <Fields>(
  changed: Changed<Fields>,
  gone: (name: FieldOf<Fields>) => boolean,
): Changed<Fields> =>
  Object.fromEntries(
    Object.entries(changed).filter(([name]) => !gone(name as FieldOf<Fields>)),
  ) as Changed<Fields>;

/** What the person changed, seen against what is saved. */
interface BegunChanges<Fields> {
  /** Only what the person changed: what a save sends. */
  readonly changes: Partial<Fields>;
  /** The fields the person changed whose saved value is another one since, by somebody else. */
  readonly meanwhile: readonly FieldOf<Fields>[];
}

const changesOver = <Fields extends object>(
  { lists }: BegunForm<Fields>,
  written: Changed<Fields>,
  now: Fields,
): BegunChanges<Fields> => {
  const changes: Partial<Fields> = {};
  const meanwhile: FieldOf<Fields>[] = [];
  for (const name of namesOf<Fields>(written)) {
    const field = written[name];
    if (field === undefined) continue;
    const mine = lists[name]?.lay(field.over, field.mine, now[name]) ?? field.mine;
    // As it is saved now, a field is no change. It is still held: a save painted before its answer may be taken back.
    if (same(mine, now[name])) continue;
    changes[name] = mine;
    if (!field.known.some((value) => same(value, now[name]))) meanwhile.push(name);
  }
  return { changes, meanwhile };
};

/** What is left once `sent` was saved: only what was written since, over what the save made of it. */
const afterSave = <Fields extends object>(
  { lists }: BegunForm<Fields>,
  written: Changed<Fields>,
  sent: Partial<Fields>,
  saved: Fields,
): Changed<Fields> => {
  const newer = without(written, (name) => name in sent && same(written[name]?.mine, sent[name]));
  return Object.fromEntries(
    namesOf<Fields>(newer).map((name) => {
      const field = newer[name];
      const was = sent[name];
      if (field === undefined || was === undefined) return [name, field];
      const mine = lists[name]?.adopt(field.mine, was, saved[name]) ?? field.mine;
      return [name, { mine, over: saved[name], known: [...field.known, saved[name]] }];
    }),
  ) as Changed<Fields>;
};

export interface BegunFields<Fields> extends BegunChanges<Fields> {
  /** The form's fields as they stand: the person's where they changed one, what is saved now everywhere else. */
  readonly values: Fields;
  readonly change: (patch: Partial<Fields>) => void;
  /** Whether this opening brought words back. */
  readonly back: boolean;
  /** The person's changes against a project, a message, read anew: before a save sends them. */
  readonly against: (fresh: Fields) => BegunChanges<Fields>;
  /** Lets `names` go, or everything: what is saved now is shown in their place. */
  readonly clear: (names?: readonly FieldOf<Fields>[]) => void;
  /** `sent` was saved, as `saved`: it is let go, and what was written since stays, here and for the next opening. */
  readonly saved: (sent: Partial<Fields>, saved: Fields) => void;
  /** Cancelled: nothing of it comes back. The form shows what it shows until it closes. */
  readonly done: () => void;
}

export const useBegunForm = <Fields extends object>(
  form: BegunForm<Fields>,
  {
    userId,
    about,
    now,
  }: {
    readonly userId: string;
    /** What is being edited, by its id. */
    readonly about: string;
    /** What is saved at this moment. */
    readonly now: Fields;
  },
): BegunFields<Fields> => {
  const [written, setWritten] = useState<Changed<Fields>>(
    () => form.words.read(userId, about) ?? {},
  );
  const { changes, meanwhile } = changesOver(form, written, now);
  // What was written as the last change left it, for two in one turn: the second is made over the first.
  const latest = useRef(written);
  const [back, setBack] = useState(() => namesOf<Fields>(changes).length > 0);

  const show = (next: Changed<Fields>): void => {
    latest.current = next;
    setWritten(next);
  };
  const keep = (next: Changed<Fields>): void => {
    const kept = without(next, (name) => !form.keeps.includes(name) || next[name]?.mine === '');
    if (namesOf<Fields>(kept).length === 0) form.words.drop(userId, about);
    else form.words.keep(userId, about, kept);
  };

  return {
    values: { ...now, ...changes },
    changes,
    meanwhile,
    back,
    against: (fresh) => changesOver(form, latest.current, fresh),
    change: (patch): void => {
      const was = latest.current;
      const next: Record<string, unknown> = { ...was };
      for (const name of namesOf<Fields>(patch)) {
        const field = was[name];
        const saved = now[name];
        const known =
          field === undefined
            ? [saved]
            : // Saved as they last wrote it: their own save, on its way or answered.
              [...field.known, ...(same(field.mine, saved) ? [saved] : [])];
        next[name] = { mine: patch[name], over: saved, known };
      }
      // Written back to what is saved, a field is no change of theirs, unless a save on its way may still be taken back.
      const changed = without(
        next as Changed<Fields>,
        (name) =>
          name in patch &&
          same(patch[name], now[name]) &&
          (was[name]?.known ?? []).every((value) => same(value, now[name])),
      );
      show(changed);
      keep(changed);
    },
    clear: (names): void => {
      const next =
        names === undefined ? {} : without(latest.current, (name) => names.includes(name));
      show(next);
      keep(next);
      if (namesOf<Fields>(next).length === 0) setBack(false);
    },
    saved: (sent, saved): void => {
      const next = afterSave(form, latest.current, sent, saved);
      show(next);
      if (namesOf<Fields>(next).length === 0) setBack(false);
      // The page's own copy: a form opened again since may have written on.
      keep(afterSave(form, form.words.read(userId, about) ?? {}, sent, saved));
    },
    done: (): void => {
      form.words.drop(userId, about);
    },
  };
};
