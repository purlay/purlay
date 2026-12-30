/**
 * What is done to a repeat at once (D-521), from its own window and from the project's list alike: a pause, its end, and a delete, each
 * said once it is done. A pause replaces nothing of anybody's, so it is made over what somebody else changed meanwhile.
 */
import type { ItemRepeatSummary } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { useToday } from '../today';
import { dayWords } from './repeat-words';
import type { Refusal, RepeatWrites, WriteAnswer } from './use-repeat-writes';

/** A repeat as far as a pause hangs on it: whole, or as the list says it. */
type Paused = Pick<ItemRepeatSummary, 'id' | 'updatedAt' | 'pausedAt' | 'nextOn'>;

export interface RepeatWays {
  /** What stood in its way, or null once it is as asked. */
  readonly setPaused: (
    over: Paused,
    paused: boolean,
  ) => Promise<Exclude<WriteAnswer, { readonly kind: 'written' }> | null>;
  /** What was refused, or null once it is gone. */
  readonly remove: (repeat: Paused) => Promise<Refusal | null>;
}

export const useRepeatWays = (writes: RepeatWrites, title: string): RepeatWays => {
  const { t, locale } = useI18n();
  const today = useToday();
  const { show } = useWorkToast();
  const said = (message: string): void => {
    show({ glyph: 'repeat', message });
  };
  const sayPaused = (paused: boolean, nextOn: string | null): void => {
    if (paused) said(t('projects.itemRepeats.done.paused', { title }));
    else if (nextOn === null) said(t('projects.itemRepeats.done.resumedEnded', { title }));
    else
      said(
        t('projects.itemRepeats.done.resumed', { title, day: dayWords(t, locale, nextOn, today) }),
      );
  };
  return {
    setPaused: async (opened, paused): ReturnType<RepeatWays['setPaused']> => {
      const lead = t(
        paused ? 'projects.itemRepeats.failed.paused' : 'projects.itemRepeats.failed.resumed',
      );
      const write = async (
        over: Paused,
        readAnew: boolean,
      ): ReturnType<RepeatWays['setPaused']> => {
        if ((over.pausedAt !== null) === paused) {
          sayPaused(paused, over.nextOn);
          return null;
        }
        const answer = await writes.update(over, { paused }, { lead });
        if (answer.kind === 'written') {
          sayPaused(paused, answer.repeat.nextOn);
          return null;
        }
        return answer.kind === 'changed' && !readAnew ? await write(answer.now, true) : answer;
      };
      return await write(opened, false);
    },
    remove: async (repeat): Promise<Refusal | null> => {
      const why = await writes.remove(repeat);
      if (why === null) said(t('projects.itemRepeats.done.deleted', { title }));
      return why;
    },
  };
};
