/** The writes of an item that repeats (D-521): what became of each, a refusal in words and somebody else's change read again. */
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  ITEM_REPEATS_PER_WORKSPACE_MAX,
  type CreateItemRepeatRequest,
  type ItemRepeat,
  type ItemRepeatSummary,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import type { RepeatReads } from './repeat-query';

/** Why something was not written: said by the last day, or beside the buttons. */
export interface Refusal {
  readonly at: 'endsOn' | 'whole';
  readonly words: string;
}

export type WriteAnswer =
  | { readonly kind: 'written'; readonly repeat: ItemRepeat }
  /** By somebody else since it was read: the repeat as it is now. */
  | { readonly kind: 'changed'; readonly now: ItemRepeat }
  /** Somebody set it or deleted it: the item is read again, and the window shows how it is now under these words. */
  | { readonly kind: 'elsewhere'; readonly words: string }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

/** The repeat a write is made over, as it was read. */
type Over = Pick<ItemRepeatSummary, 'id' | 'updatedAt'>;

/** What a refused change says: how it begins, and who may where it is no question of who set it. */
interface Said {
  readonly lead: string;
  readonly forbidden?: string;
}

export interface RepeatWrites {
  readonly set: (input: CreateItemRepeatRequest) => Promise<WriteAnswer>;
  /** Writes over the repeat as it was read. */
  readonly update: (
    over: Over,
    input: Omit<UpdateItemRepeatRequest, 'expectedUpdatedAt'>,
    said: Said,
  ) => Promise<WriteAnswer>;
  /** What was refused, or null once it is gone. */
  readonly remove: (repeat: Over) => Promise<Refusal | null>;
}

export const useRepeatWrites = (
  /** The project the repeat is in, or a new one is set in. */
  projectId: string,
  { readAgain, hold, gone, itemsChanged }: RepeatReads,
): RepeatWrites => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeWorkFailure();

  const refused = (words: string, at: Refusal['at'] = 'whole'): WriteAnswer => ({
    kind: 'refused',
    refusal: { at, words },
  });
  const elsewhere = async (words: string): Promise<WriteAnswer> => {
    await readAgain();
    itemsChanged();
    return { kind: 'elsewhere', words };
  };
  const written = async (repeat: ItemRepeat): Promise<WriteAnswer> => {
    await hold(repeat);
    itemsChanged();
    return { kind: 'written', repeat };
  };

  /** What became of a change the server refused; where that cannot be read either, the change is said not to be made. */
  const refusedChange = async (
    failure: unknown,
    input: Parameters<RepeatWrites['update']>[1],
    { lead, forbidden }: Said,
  ): Promise<WriteAnswer> => {
    const code = codeOf(failure);
    if (code === 'ITEM_REPEAT_CHANGED') {
      const now = await readAgain();
      return now === null
        ? { kind: 'elsewhere', words: t('projects.itemRepeats.elsewhere.deleted') }
        : { kind: 'changed', now };
    }
    if (code === 'ITEM_REPEAT_NOT_FOUND')
      return await elsewhere(t('projects.itemRepeats.elsewhere.deleted'));
    if (code === 'WORK_ITEM_NOT_FOUND')
      return refused(`${lead} ${t('projects.itemRepeats.failed.itemGone')}`);
    if (code === 'FORBIDDEN') return refused(forbidden ?? t('projects.itemRepeats.notYours'));
    // Of an item it is to be made from, nothing is wrong with its days.
    if (code === 'VALIDATION_FAILED' && input.fromItemId === undefined)
      return refused(t('projects.itemRepeats.wrong.neverAgain'), 'endsOn');
    return refused(`${lead} ${describe(failure)}`);
  };

  return {
    set: async (input): Promise<WriteAnswer> => {
      try {
        return await written(await api.createItemRepeat(workspace.id, projectId, input));
      } catch (failure) {
        const code = codeOf(failure);
        if (code === 'ITEM_HAS_REPEAT')
          return await elsewhere(t('projects.itemRepeats.elsewhere.set'));
        if (code === 'ITEM_REPEATS_LIMIT')
          return refused(
            t('projects.itemRepeats.failed.limit', {
              project: ITEM_REPEATS_PER_PROJECT_MAX,
              workspace: ITEM_REPEATS_PER_WORKSPACE_MAX,
            }),
          );
        if (code === 'FORBIDDEN') return refused(t('projects.itemRepeats.failed.container'));
        return refused(`${t('projects.itemRepeats.failed.set')} ${describe(failure)}`);
      }
    },
    update: async (over, input, said): Promise<WriteAnswer> => {
      try {
        return await written(
          await api.updateItemRepeat(workspace.id, projectId, over.id, {
            ...input,
            expectedUpdatedAt: over.updatedAt,
          }),
        );
      } catch (failure) {
        try {
          return await refusedChange(failure, input, said);
        } catch (unread) {
          return refused(`${said.lead} ${describe(unread)}`);
        }
      }
    },
    remove: async (repeat): Promise<Refusal | null> => {
      try {
        await api.deleteItemRepeat(workspace.id, projectId, repeat.id);
      } catch (failure) {
        const code = codeOf(failure);
        // Gone already is what was asked for.
        if (code !== 'ITEM_REPEAT_NOT_FOUND')
          return {
            at: 'whole',
            words:
              code === 'FORBIDDEN'
                ? t('projects.itemRepeats.notYours')
                : `${t('projects.itemRepeats.failed.deleted')} ${describe(failure)}`,
          };
      }
      await gone();
      itemsChanged();
      return null;
    },
  };
};
