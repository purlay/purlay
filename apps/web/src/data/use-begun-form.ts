/**
 * A form whose words are lost only when the person asks (#2483): Cancel, or an emptied field. Closed any other way, by a press
 * outside, Escape, a toast, Back or another page, it opens again as it was left, for the page's life (`begun-words.ts`).
 *
 * Only what the person changed is kept, field by field, each with the value it was written over. So a field they did not touch
 * is always the one saved now, and one that somebody else changed meanwhile is known (`meanwhile`) and can be said before a save
 * puts theirs in its place.
 */
import { useRef, useState } from 'react';
import { begunOnPage, type BegunWords } from './begun-words';

type FieldOf<Fields> = keyof Fields & string;

/** The fields the person changed: what they wrote, and what was saved when they wrote it. */
type Changed<Fields> = {
  readonly [Name in FieldOf<Fields>]?: {
    readonly mine: Fields[Name];
    readonly over: Fields[Name];
  };
};

export interface BegunForm<Fields> {
  readonly keeps: readonly FieldOf<Fields>[];
  readonly words: BegunWords<Changed<Fields>>;
}

/**
 * A form's keeping, made once beside the form. `keeps` names the fields that may be kept; one it does not name works as any
 * field and is gone with the form. **A password, a token, a webhook's secret or address, a code is never named here.**
 */
export const begunForm = <Fields extends object>(
  keeps: readonly FieldOf<Fields>[],
): BegunForm<Fields> => ({ keeps, words: begunOnPage<Changed<Fields>>() });

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const namesOf = <Fields>(changed: Changed<Fields>): readonly FieldOf<Fields>[] =>
  Object.keys(changed) as FieldOf<Fields>[];

const without = <Fields>(
  changed: Changed<Fields>,
  gone: (name: FieldOf<Fields>) => boolean,
): Changed<Fields> =>
  Object.fromEntries(
    Object.entries(changed).filter(([name]) => !gone(name as FieldOf<Fields>)),
  ) as Changed<Fields>;

export interface BegunFields<Fields> {
  /** The form's fields as they stand: the person's where they changed one, what is saved now everywhere else. */
  readonly values: Fields;
  /** Only what the person changed: what a save sends. */
  readonly changes: Partial<Fields>;
  readonly change: (patch: Partial<Fields>) => void;
  /** Whether this opening brought words back. */
  readonly back: boolean;
  /** The fields the person changed whose saved value is another one since. */
  readonly meanwhile: readonly FieldOf<Fields>[];
  /** Lets `names` go, or everything: what is saved now is shown in their place. */
  readonly clear: (names?: readonly FieldOf<Fields>[]) => void;
  /** Sent, or cancelled: nothing of it comes back. The form shows what it shows until it closes. */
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
  // As it is saved now, a field is no change. It is still held: a save painted before its answer may be taken back.
  const changed = without(written, (name) => same(written[name]?.mine, now[name]));
  // What was written as the last change left it, for two in one turn: the second is made over the first.
  const latest = useRef(written);
  const [back, setBack] = useState(() => namesOf(changed).length > 0);
  const [settled, setSettled] = useState(false);

  const hold = (next: Changed<Fields>): void => {
    latest.current = next;
    setWritten(next);
    const kept = without(next, (name) => !form.keeps.includes(name) || next[name]?.mine === '');
    if (namesOf(kept).length === 0) form.words.drop(userId, about);
    else form.words.keep(userId, about, kept);
  };

  const changes = Object.fromEntries(
    namesOf(changed).map((name) => [name, changed[name]?.mine]),
  ) as Partial<Fields>;

  return {
    values: { ...now, ...changes },
    changes,
    change: (patch): void => {
      const was = latest.current;
      const patched = Object.fromEntries(
        (Object.keys(patch) as FieldOf<Fields>[]).map((name) => [
          name,
          { mine: patch[name], over: was[name] === undefined ? now[name] : was[name].over },
        ]),
      ) as Changed<Fields>;
      setSettled(false);
      // Written back to what is saved, a field is no change of theirs.
      hold(
        without({ ...was, ...patched }, (name) => name in patch && same(patch[name], now[name])),
      );
    },
    back,
    meanwhile: settled
      ? []
      : namesOf(changed).filter((name) => !same(changed[name]?.over, now[name])),
    clear: (names): void => {
      const next =
        names === undefined ? {} : without(latest.current, (name) => names.includes(name));
      hold(next);
      if (namesOf(next).length === 0) setBack(false);
    },
    done: (): void => {
      form.words.drop(userId, about);
      setSettled(true);
    },
  };
};
