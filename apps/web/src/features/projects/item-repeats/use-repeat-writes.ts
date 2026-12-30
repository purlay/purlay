/** The writes of an item that repeats (D-521): what became of each, a refusal in words and somebody else's change read again. */
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  ITEM_REPEATS_PER_WORKSPACE_MAX,
  type CreateItemRepeatRequest,
  type ItemRepeat,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import type { RepeatOfItemQuery } from './repeat-query';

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

export interface RepeatWrites {
  readonly set: (input: CreateItemRepeatRequest) => Promise<WriteAnswer>;
  /** Writes over the repeat as it was read; `lead` begins what is said where it was not. */
  readonly update: (
    over: ItemRepeat,
    input: Omit<UpdateItemRepeatRequest, 'expectedUpdatedAt'>,
    lead: string,
  ) => Promise<WriteAnswer>;
  /** What was refused, or null once it is gone. */
  readonly remove: (repeat: ItemRepeat) => Promise<Refusal | null>;
}

export const useRepeatWrites = (
  /** The project the repeat is in, or a new one is set in. */
  projectId: string,
  { readAgain, hold, itemChanged }: Pick<RepeatOfItemQuery, 'readAgain' | 'hold' | 'itemChanged'>,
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
    itemChanged();
    return { kind: 'elsewhere', words };
  };
  const written = async (repeat: ItemRepeat): Promise<WriteAnswer> => {
    await hold(repeat);
    itemChanged();
    return { kind: 'written', repeat };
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
    update: async (over, input, lead): Promise<WriteAnswer> => {
      try {
        return await written(
          await api.updateItemRepeat(workspace.id, projectId, over.id, {
            ...input,
            expectedUpdatedAt: over.updatedAt,
          }),
        );
      } catch (failure) {
        const code = codeOf(failure);
        if (code === 'ITEM_REPEAT_CHANGED') {
          const now = await readAgain();
          return now.kind === 'one'
            ? { kind: 'changed', now: now.repeat }
            : { kind: 'elsewhere', words: t('projects.itemRepeats.elsewhere.deleted') };
        }
        if (code === 'ITEM_REPEAT_NOT_FOUND')
          return await elsewhere(t('projects.itemRepeats.elsewhere.deleted'));
        if (code === 'FORBIDDEN') return refused(t('projects.itemRepeats.notYours'));
        if (code === 'VALIDATION_FAILED')
          return refused(t('projects.itemRepeats.wrong.neverAgain'), 'endsOn');
        return refused(`${lead} ${describe(failure)}`);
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
      itemChanged();
      return null;
    },
  };
};
