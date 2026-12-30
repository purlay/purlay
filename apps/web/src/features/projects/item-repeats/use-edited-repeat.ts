/**
 * An item being set to repeat, or how it does being changed (D-521). What is chosen is kept by the shared begun form (D-520) until it
 * is saved or cancelled. A repeat is written over as it was read: changed by somebody else meanwhile, it is read again and shown
 * before anything of theirs is replaced. A set sent again after a lost answer finds the repeat it made, by its id.
 */
import { useEffect, useState } from 'react';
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
  sameRule,
  standingOf,
  type RepeatField,
  type RepeatFields,
  type Saved,
} from './repeat-form';
import type { RepeatOfItemQuery, RepeatOfOne } from './repeat-query';
import { dayWords } from './repeat-words';
import { useRepeatWrites, type Refusal, type WriteAnswer } from './use-repeat-writes';

const REPEAT_FORM = begunForm<RepeatFields>(['rhythm', 'endsOn']);
const FIELD_LABEL = {
  rhythm: 'projects.itemRepeats.howOften',
  endsOn: 'projects.itemRepeats.endsOn',
} as const satisfies Readonly<Record<keyof RepeatFields, string>>;

/** How an item repeats, or that it does not: what the form is opened on. */
export type Editable = Exclude<RepeatOfOne, { readonly kind: 'unreadable' }>;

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
  const isSet = saved !== null;
  useEffect(() => {
    // What was begun before it was set is over: it would come back once the repeat is deleted.
    if (isSet) REPEAT_FORM.words.drop(user.id, read.item.id);
  }, [isSet, user.id, read.item.id]);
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
        : sameRule(rule, saved.rule)
          ? null
          : { was, now: soonest },
  };
};

export const useEditedRepeat = ({
  projectId,
  read,
  title,
  reads,
  onElsewhere,
}: {
  /** The project the repeat is in, or a new one is set in. */
  readonly projectId: string;
  readonly read: Editable;
  readonly title: string;
  readonly reads: Pick<RepeatOfItemQuery, 'readAgain' | 'hold' | 'itemChanged'>;
  /** Said over the form that takes this one's place: what somebody else did. */
  readonly onElsewhere: (words: string) => void;
}): EditedRepeat => {
  const { t, locale } = useI18n();
  const today = useToday();
  const { show } = useWorkToast();
  const writes = useRepeatWrites(projectId, reads);
  const held = useHeldRepeat(read);
  const { begun } = held;
  // One id for as long as the form is open: Set again after a lost answer finds the one it made.
  const [id] = useState(() => messageId(systemClock.now()));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [savesOverTheirs, setSavesOverTheirs] = useState(false);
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

  const set = async (): Promise<ItemRepeat> => {
    const rule = ruleOf(begun.values.rhythm);
    if (rule === null) throw new NotWritten('no rhythm');
    const { endsOn } = begun.values;
    const answer = await writes.set({ id, fromItemId: read.item.id, rule, endsOn });
    if (answer.kind !== 'written') throw notWritten(answer);
    // One an earlier press made, its answer lost: with what the form held then.
    const since = changeOf(begun.values, answer.repeat);
    if (Object.keys(since).length === 0) return answer.repeat;
    const then = await writes.update(answer.repeat, since, t('projects.itemRepeats.failed.saved'));
    if (then.kind !== 'written') throw notWritten(then);
    return then.repeat;
  };
  const change = async (opened: ItemRepeat): Promise<ItemRepeat> => {
    const pressed = begun.press();
    const write = async (over: ItemRepeat, readAnew: boolean): Promise<ItemRepeat> => {
      const now = fieldsOf(over);
      const sending = pressed(now);
      const input = changeOf({ ...now, ...sending.changes }, over);
      // As it is saved now: this save's own, its answer lost, or somebody chose the same.
      if (Object.keys(input).length === 0) return over;
      if (readAnew && sending.meanwhile.length > 0)
        throw notWritten({ kind: 'changed', now: over });
      const answer = await writes.update(over, input, t('projects.itemRepeats.failed.saved'));
      if (answer.kind === 'written') return answer.repeat;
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
    meanwhile: saved === null ? [] : begun.meanwhile.map((field) => t(FIELD_LABEL[field])),
    problems: formProblems(begun.values),
    refusal,
    savesOverTheirs,
    save: async (): Promise<void> => {
      setRefusal(null);
      const { nextOn } = await (saved === null ? set() : change(saved));
      begun.done();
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
    setPaused: async (paused): Promise<void> => {
      if (saved === null) return;
      setRefusal(null);
      const lead = t(
        paused ? 'projects.itemRepeats.failed.paused' : 'projects.itemRepeats.failed.resumed',
      );
      const write = async (over: ItemRepeat, readAnew: boolean): Promise<ItemRepeat> => {
        if ((over.pausedAt !== null) === paused) return over;
        const answer = await writes.update(over, { paused }, lead);
        if (answer.kind === 'written') return answer.repeat;
        if (answer.kind === 'changed' && !readAnew) return await write(answer.now, true);
        throw notWritten(answer);
      };
      const { nextOn } = await write(saved, false);
      if (paused) said(t('projects.itemRepeats.done.paused', { title }));
      else
        said(
          nextOn === null
            ? t('projects.itemRepeats.done.resumedEnded', { title })
            : t('projects.itemRepeats.done.resumed', {
                title,
                day: dayWords(t, locale, nextOn, today),
              }),
        );
    },
    remove: async (): Promise<void> => {
      if (saved === null) return;
      setRefusal(null);
      const why = await writes.remove(saved);
      if (why !== null) throw refuse(why);
      begun.done();
      said(t('projects.itemRepeats.done.deleted', { title }));
    },
  };
};
