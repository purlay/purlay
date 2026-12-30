/**
 * An item being set to repeat, or how it does being changed (D-521). What is chosen is kept by the shared begun form (D-520) until it
 * is saved or cancelled. A repeat is written over as it was read: changed by somebody else meanwhile, it is read again and shown
 * before anything of theirs is replaced. A set sent again after a lost answer finds the repeat it made, by its id.
 */
import { useEffect, useRef, useState } from 'react';
import { messageId, type ItemRepeat } from '@purlay/types';
import { begunForm, useBegunForm, type BegunFields } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useSession } from '../../session/session';
import { useWorkToast } from '../parts/work-toast';
import { useToday } from '../today';
import {
  changeOf,
  comingDays,
  fieldsOf,
  firstFields,
  formProblems,
  ruleOf,
  standingOf,
  type RepeatField,
  type RepeatFields,
  type Saved,
} from './repeat-form';
import type { RepeatReads } from './repeat-query';
import { dayWords } from './repeat-words';
import { useRepeatWays } from './use-repeat-ways';
import { useRepeatWrites, type Refusal, type WriteAnswer } from './use-repeat-writes';

const FIELDS = ['rhythm', 'endsOn'] as const satisfies readonly (keyof RepeatFields)[];
const REPEAT_FORM = begunForm<RepeatFields>(FIELDS);
const FIELD_LABEL = {
  rhythm: 'projects.itemRepeats.howOften',
  endsOn: 'projects.itemRepeats.endsOn',
} as const satisfies Readonly<Record<keyof RepeatFields, string>>;

/** How an item repeats, or that it does not: what the form is opened on. */
export type Editable =
  | { readonly kind: 'none'; readonly item: { readonly id: string } }
  | {
      readonly kind: 'one';
      readonly repeat: ItemRepeat;
      /** The one it was opened from; none from the project's list, where it may have left none. */
      readonly item?: { readonly id: string };
    };

type Pressed = ReturnType<BegunFields<RepeatFields>['press']>;

/** Not written; why is said in the window already. */
class NotWritten extends Error {}

export interface EditedRepeat {
  readonly begun: BegunFields<RepeatFields>;
  /** What somebody else changed under the person's change, as the form calls it. */
  readonly meanwhile: readonly string[];
  readonly problems: readonly RepeatField[];
  readonly refusal: Refusal | null;
  /** The day the form's rhythm is counted from: a yearly one's month. */
  readonly countedFrom: string;
  /** The next days of what the form holds; empty where it holds no rhythm, or one that would not come again. */
  readonly coming: readonly string[];
  /** The form holds a rhythm that would not come again by its last day. */
  readonly neverAgain: boolean;
  /** The day it would have come, and the later one another rhythm gives it; null where none is skipped. */
  readonly skips: { readonly was: string; readonly now: string } | null;
  /** Nothing in it differs from what is saved. */
  readonly untouched: boolean;
  /** What somebody else changed is shown now: the next press is a save of its own, not the refused one tried again. */
  readonly savesOverTheirs: boolean;
  /** Each rejects where it was not written, its reason said in the window. */
  readonly save: () => Promise<void>;
  /** Whether the person wrote on since they pressed Save: the window is not taken from them. */
  readonly writtenSince: () => boolean;
  readonly setPaused: (paused: boolean) => Promise<void>;
  readonly remove: () => Promise<void>;
}

/** What the form holds beside what is saved, and the days it would give. */
const useHeldRepeat = (
  read: Editable,
): Pick<
  EditedRepeat,
  'begun' | 'countedFrom' | 'coming' | 'neverAgain' | 'skips' | 'untouched'
> => {
  const { user } = useSession();
  const today = useToday();
  const [first] = useState(() => firstFields(today));
  const saved: Saved | null = read.kind === 'one' ? read.repeat : null;
  const begun = useBegunForm(REPEAT_FORM, {
    userId: user.id,
    about: read.kind === 'one' ? read.repeat.id : read.item.id,
    now: saved === null ? first : fieldsOf(saved),
  });
  const setItemId = read.kind === 'one' ? read.item?.id : undefined;
  useEffect(() => {
    // What was begun before it was set is over: it would come back once the repeat is deleted.
    if (setItemId !== undefined) REPEAT_FORM.words.drop(user.id, setItemId);
  }, [setItemId, user.id]);
  const rule = ruleOf(begun.values.rhythm);
  const { endsOn } = begun.values;
  const coming = rule === null ? [] : comingDays({ rule, endsOn }, saved, today);
  const untouched = saved !== null && Object.keys(changeOf(begun.values, saved)).length === 0;
  const [soonest] = coming;
  // One that was missed would be made today.
  const due = saved?.nextOn ?? null;
  const was = due !== null && due < today ? today : due;
  return {
    begun,
    countedFrom: rule === null ? today : standingOf({ rule, endsOn }, saved, today).rhythm.startsOn,
    coming,
    untouched,
    // One that has ended is told so by itself, before anything is changed.
    neverAgain: rule !== null && coming.length === 0 && !untouched,
    skips:
      saved === null || was === null || soonest === undefined || soonest <= was
        ? null
        : { was, now: soonest },
  };
};

export const useEditedRepeat = ({
  projectId,
  read,
  title,
  reads,
  onSet,
  onElsewhere,
}: {
  /** The project the repeat is in, or a new one is set in. */
  readonly projectId: string;
  readonly read: Editable;
  readonly title: string;
  readonly reads: RepeatReads;
  /** Set while the person wrote on: the window stays, on the repeat it made. */
  readonly onSet?: ((repeat: ItemRepeat) => Promise<void>) | undefined;
  /** Said over the form that takes this one's place: what somebody else did. */
  readonly onElsewhere: (words: string) => void;
}): EditedRepeat => {
  const { t, locale } = useI18n();
  const { user } = useSession();
  const today = useToday();
  const { show } = useWorkToast();
  const writes = useRepeatWrites(projectId, reads);
  const ways = useRepeatWays(writes, title);
  const held = useHeldRepeat(read);
  const { begun } = held;
  // One id for as long as the form is open: Set again after a lost answer finds the one it made.
  const [id] = useState(() => messageId(systemClock.now()));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [savesOverTheirs, setSavesOverTheirs] = useState(false);
  const written = useRef(false);
  const saved = read.kind === 'one' ? read.repeat : null;

  const refuse = (why: Refusal): NotWritten => {
    setRefusal(why);
    return new NotWritten(why.words);
  };
  /** What stands in the way of an answer that is no repeat. */
  const notWritten = (answer: Exclude<WriteAnswer, { readonly kind: 'written' }>): NotWritten => {
    switch (answer.kind) {
      case 'refused':
        return refuse(answer.refusal);
      case 'elsewhere':
        begun.done();
        onElsewhere(answer.words);
        return new NotWritten(answer.words);
      case 'changed':
        setSavesOverTheirs(true);
        return refuse({ at: 'whole', words: t('projects.itemRepeats.elsewhere.changed') });
    }
  };

  const set = async (fromItemId: string): Promise<ItemRepeat> => {
    const rule = ruleOf(begun.values.rhythm);
    if (rule === null) throw new NotWritten('no rhythm');
    const { endsOn } = begun.values;
    const answer = await writes.set({ id, fromItemId, rule, endsOn });
    if (answer.kind !== 'written') throw notWritten(answer);
    // One an earlier press made, its answer lost: with what the form held then.
    const since = changeOf(begun.values, answer.repeat);
    if (Object.keys(since).length === 0) return answer.repeat;
    const then = await writes.update(answer.repeat, since, {
      lead: t('projects.itemRepeats.failed.saved'),
    });
    if (then.kind !== 'written') throw notWritten(then);
    return then.repeat;
  };
  /** What was written since Save was pressed goes on over the repeat it made, here and for the next opening. */
  const goesOn = async (itemId: string, pressed: Pressed, repeat: ItemRepeat): Promise<void> => {
    const now = fieldsOf(repeat);
    pressed(now).saved(FIELDS, now);
    const later = REPEAT_FORM.words.read(user.id, itemId);
    if (later !== undefined) REPEAT_FORM.words.keep(user.id, repeat.id, later);
    REPEAT_FORM.words.drop(user.id, itemId);
    await onSet?.(repeat);
  };
  const setAnew = async (itemId: string): Promise<ItemRepeat> => {
    const pressed = begun.press();
    const repeat = await set(itemId);
    if (written.current) await goesOn(itemId, pressed, repeat);
    else begun.done();
    return repeat;
  };
  const change = async (opened: ItemRepeat): Promise<ItemRepeat> => {
    const pressed = begun.press();
    const write = async (over: ItemRepeat, readAnew: boolean): Promise<ItemRepeat> => {
      const now = fieldsOf(over);
      const sending = pressed(now);
      const input = changeOf({ ...now, ...sending.changes }, over);
      // As it is saved now: this save's own, its answer lost, or somebody chose the same.
      if (Object.keys(input).length === 0) {
        sending.saved(FIELDS, now);
        return over;
      }
      if (readAnew && sending.meanwhile.length > 0)
        throw notWritten({ kind: 'changed', now: over });
      const answer = await writes.update(over, input, {
        lead: t('projects.itemRepeats.failed.saved'),
      });
      if (answer.kind === 'written') {
        sending.saved(FIELDS, fieldsOf(answer.repeat));
        return answer.repeat;
      }
      // Changed since: it is written over that where nothing of theirs is replaced.
      if (answer.kind === 'changed' && !readAnew) return await write(answer.now, true);
      throw notWritten(answer);
    };
    return await write(opened, false);
  };
  const said = (message: string): void => {
    show({ glyph: 'repeat', message });
  };

  return {
    ...held,
    begun: {
      ...begun,
      change: (patch): void => {
        written.current = true;
        begun.change(patch);
      },
      clear: (): void => {
        setRefusal(null);
        begun.clear();
      },
    },
    meanwhile: saved === null ? [] : begun.meanwhile.map((field) => t(FIELD_LABEL[field])),
    problems: formProblems(begun.values),
    refusal,
    savesOverTheirs,
    save: async (): Promise<void> => {
      setRefusal(null);
      written.current = false;
      const { nextOn } = await (read.kind === 'none' ? setAnew(read.item.id) : change(read.repeat));
      if (nextOn === null) {
        said(t('projects.itemRepeats.done.savedPaused'));
        return;
      }
      const day = dayWords(t, locale, nextOn, today);
      said(
        saved === null
          ? t('projects.itemRepeats.done.set', { title, day })
          : t('projects.itemRepeats.done.saved', { day }),
      );
    },
    writtenSince: () => written.current,
    setPaused: async (paused): Promise<void> => {
      if (saved === null) return;
      setRefusal(null);
      const answer = await ways.setPaused(saved, paused);
      if (answer !== null) throw notWritten(answer);
    },
    remove: async (): Promise<void> => {
      if (saved === null) return;
      setRefusal(null);
      const why = await ways.remove(saved);
      if (why !== null) throw refuse(why);
      begun.done();
    },
  };
};
