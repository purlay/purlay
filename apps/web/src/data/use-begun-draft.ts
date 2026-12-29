/**
 * A form for something new whose words are lost only when the person asks, or once it is made (#2483): the other half of
 * `use-begun-form.ts`, which is for a form over something saved. Closed any other way it opens again as it was left, for the
 * page's life (`begun-words.ts`), and a field nobody changed is what the form opens with today.
 *
 * What is made has one id from its first word on, so a try again after a lost answer makes it once. Once it is made, what it was
 * made from is ended, and **what was written since the press starts the next one under an id of its own**: sent under the old one
 * the server would answer with what is there, and the words would be gone.
 */
import { useEffect, useRef, useState } from 'react';
import { messageId } from '@purlay/types';
import { systemClock } from '../system-clock';
import { begunOnPage, type BegunWords } from './begun-words';

type FieldOf<Draft> = keyof Draft & string;

/** What was begun: the fields that are not what the form opens with. */
interface Begun<Draft> {
  readonly id: string;
  readonly fields: Partial<Draft>;
}

/** What is left of a begun draft now that the thing it was sent as is there. */
type Rest<Draft> = (held: Begun<Draft>) => Begun<Draft>;

export interface DraftForm<Draft> {
  readonly keeps: readonly FieldOf<Draft>[];
  readonly choices: readonly FieldOf<Draft>[];
  readonly typed: (fields: Partial<Draft>) => boolean;
  readonly renewed: (fields: Partial<Draft>) => Partial<Draft>;
  readonly words: BegunWords<Begun<Draft>>;
  /** The openings on screen: one opened again while the last was being made is told that it is there. */
  readonly open: Set<(rest: Rest<Draft>) => void>;
}

/**
 * A form's keeping, made once beside the form. `keeps` names the fields that may be kept; one it does not name works as any
 * field and is gone with the form. **A password, a token, a webhook's secret or address, a code, and a choice that gives
 * somebody a right are never named here.**
 */
export const begunDraft = <Draft extends object>({
  keeps,
  choices = [],
  typed = (fields): boolean =>
    Object.entries(fields).some(
      ([name, value]) =>
        !choices.includes(name as FieldOf<Draft>) &&
        !(typeof value === 'string' && value.trim() === ''),
    ),
  renewed = (fields): Partial<Draft> => fields,
}: {
  readonly keeps: readonly FieldOf<Draft>[];
  /** Fields that are no draft by themselves (a kind, a template): kept beside words, and as they are for the next one. */
  readonly choices?: readonly FieldOf<Draft>[];
  /** Whether what was changed is worth bringing back: by default, anything but a choice or blanks. */
  readonly typed?: (fields: Partial<Draft>) => boolean;
  /** What is left for the next one, where a field has ids of its own that are taken now. */
  readonly renewed?: (fields: Partial<Draft>) => Partial<Draft>;
}): DraftForm<Draft> => ({
  keeps,
  choices,
  typed,
  renewed,
  words: begunOnPage<Begun<Draft>>(),
  open: new Set(),
});

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const only = <Draft>(
  fields: Partial<Draft>,
  wanted: (name: FieldOf<Draft>, value: unknown) => boolean,
): Partial<Draft> =>
  Object.fromEntries(
    Object.entries(fields).filter(([name, value]) => wanted(name as FieldOf<Draft>, value)),
  ) as Partial<Draft>;

const newId = (): string => messageId(systemClock.now());

/** Something new on its way, made from what the form held as it was pressed. */
export interface MakingDraft<Draft> {
  readonly id: string;
  readonly draft: Draft;
  /**
   * It is there. The form shows it until it closes, or starts the `next` one where it stays open for that. Where an earlier press
   * had made it, `as` is what that one held: what differs from it was written since, and is the next one's.
   */
  readonly made: (after?: { readonly next: boolean; readonly as?: Partial<Draft> }) => void;
}

export interface BegunDraft<Draft> {
  /** What it will be made under. */
  readonly id: string;
  readonly draft: Draft;
  /** Whether this opening brought words back. */
  readonly back: boolean;
  readonly change: (patch: Partial<Draft>) => void;
  /** Its making was asked for: from here on that is about what the form holds now. */
  readonly press: () => MakingDraft<Draft>;
  /** Empties the form, but for its choices. */
  readonly clear: () => void;
  /** Cancelled: nothing of it comes back. The form shows what it shows until it closes. */
  readonly done: () => void;
}

export const useBegunDraft = <Draft extends object>(
  form: DraftForm<Draft>,
  {
    userId,
    about,
    empty,
  }: {
    readonly userId: string;
    /** Where it is being made, by its id. */
    readonly about: string;
    /** What the form opens with. */
    readonly empty: Draft;
  },
): BegunDraft<Draft> => {
  const { words, open, keeps, choices, typed, renewed } = form;
  const [left] = useState(() => words.read(userId, about));
  const [begun, setBegun] = useState<Begun<Draft>>(() => left ?? { id: newId(), fields: {} });
  const [back, setBack] = useState(left !== undefined);
  // What was made here and is still shown, until the form closes: what is written over it is the next one's.
  const [shown, setShown] = useState<Draft | null>(null);
  // As the last change left it, for two in one turn: the second is made over the first.
  const latest = useRef(begun);
  const base = shown ?? empty;

  const show = (next: Begun<Draft>): void => {
    latest.current = next;
    setBegun(next);
  };
  const keep = ({ id, fields }: Begun<Draft>): void => {
    const kept = only(fields, (name) => keeps.includes(name));
    if (typed(kept)) words.keep(userId, about, { id, fields: kept });
    else words.drop(userId, about);
  };

  useEffect(() => {
    const told = (rest: Rest<Draft>): void => {
      const next = rest(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      setBegun(next);
      setBack(false);
    };
    open.add(told);
    return (): void => {
      open.delete(told);
    };
  }, [open]);

  return {
    id: begun.id,
    draft: { ...base, ...begun.fields },
    back,
    change: (patch): void => {
      const { id, fields } = latest.current;
      const next = {
        id,
        fields: only<Draft>({ ...fields, ...patch }, (name, value) => !same(value, base[name])),
      };
      show(next);
      keep(next);
    },
    press: (): MakingDraft<Draft> => {
      const { id, fields: pressed } = latest.current;
      const draft = { ...base, ...pressed };
      return {
        id,
        draft,
        made: ({ next, as = {} } = { next: false }): void => {
          const taken = { ...pressed, ...as };
          const nextId = newId();
          const rest: Rest<Draft> = (held) =>
            held.id !== id
              ? held
              : {
                  id: nextId,
                  fields: renewed(
                    only<Draft>(
                      held.fields,
                      (name, value) => choices.includes(name) || !same(value, taken[name]),
                    ),
                  ),
                };
          if (!next) setShown(draft);
          for (const tell of open) tell(rest);
          // The page's own copy, which outlives the form it was pressed in.
          const kept = words.read(userId, about);
          if (kept !== undefined) keep(rest(kept));
        },
      };
    },
    clear: (): void => {
      const next = {
        id: newId(),
        fields: only<Draft>(latest.current.fields, (name) => choices.includes(name)),
      };
      show(next);
      words.drop(userId, about);
      setBack(false);
    },
    done: (): void => {
      words.drop(userId, about);
    },
  };
};
