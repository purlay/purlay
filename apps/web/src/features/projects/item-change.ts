/**
 * What every place that changes a work item shares (D-364): asking and reading the list again either way, the server's
 * refusal said where it belongs, and the reason a title would be refused, said before anything is sent.
 */
import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_TITLE_MAX, type WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import type { MessageKey, Translate } from '../../i18n/types';
import { useToast } from '../../ui/toast';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { SAID_WHILE_TYPING, characters, titleProblem, type TitleProblem } from './work-item-text';

/**
 * Whether Delete is offered on an item: to the one who made it and to the workspace's owners and admins, the rule the server
 * holds (`features/projects/work-items.ts`); anyone else is not shown the button.
 */
export const useCanDelete = (): ((item: WorkItem) => boolean) => {
  const { user } = useSession();
  const role = useWorkspaceRole();
  const admin = role === 'owner' || role === 'admin';
  const canDelete = (item: WorkItem): boolean => admin || item.createdBy === user.id;
  return canDelete;
};

/**
 * Asks, reads the list again either way, and says why when the server refused: in a toast, unless the
 * form that asked says it beside the field it concerns (`saidInPlace` answers whether it did). A failure
 * said here is taken back when the same change, asked again from the same place, succeeds: the toast
 * must not say the item was not deleted once it has been.
 */
export const useChange = (): ((
  ask: () => Promise<unknown>,
  failed: string,
  saidInPlace?: (failure: unknown) => boolean,
) => Promise<boolean>) => {
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show, dismiss } = useToast();
  const describe = useDescribeFailure();
  // The toast each kind of failure said, by its sentence: what a later success of the same change takes back.
  const said = useRef(new Map<string, number>());
  return async (ask, failed, saidInPlace) => {
    try {
      await ask();
      const earlier = said.current.get(failed);
      if (earlier !== undefined) {
        dismiss(earlier);
        said.current.delete(failed);
      }
      return true;
    } catch (failure) {
      if (saidInPlace?.(failure) !== true) {
        said.current.set(failed, show({ message: `${failed} ${describe(failure)}` }));
      }
      return false;
    } finally {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    }
  };
};

export type ItemField = 'title' | 'body';

/**
 * What is wrong with a field the server refused, by the field it names. The server's own words are for a
 * log (`data/failure.ts`); the rule each field breaks is the contract's (`name` and `plain-text`).
 */
export const REFUSED = {
  title: 'projects.items.titleInvalid',
  body: 'projects.items.bodyInvalid',
} as const satisfies Readonly<Record<ItemField, MessageKey>>;

/** The fields of an item a refusal names, title first; none for any other failure. */
export const refusedFields = (failure: unknown): readonly ItemField[] =>
  isApiError(failure) && failure.code === 'VALIDATION_FAILED'
    ? (['title', 'body'] as const).filter((field) => field in failure.fields)
    : [];

/** The sentence for each thing a title may be refused for, but its length, which says the count. */
const TITLE_REASON = {
  lineBreak: 'projects.items.title.lineBreak',
  tab: 'projects.items.title.tab',
  direction: 'projects.items.title.direction',
  control: 'projects.items.title.control',
  unsaveable: 'projects.items.titleInvalid',
  empty: 'projects.items.title.empty',
  blank: 'projects.items.title.blank',
  invisible: 'projects.items.title.invisible',
} as const satisfies Readonly<Record<Exclude<TitleProblem, 'tooLong'>, MessageKey>>;

/**
 * What is wrong with the title typed, said before anything is sent; null when nothing is, or nothing yet.
 * A new title with nothing to see is only said once the person has tried to send it (`tried`), or a first
 * keystroke would be scolded; a title being edited had words, so taking them all away is said at once.
 */
export const titleReason = (t: Translate, typed: string, tried: boolean): string | null => {
  const problem = titleProblem(typed);
  if (problem === null || (!tried && !SAID_WHILE_TYPING.has(problem))) return null;
  return problem === 'tooLong'
    ? t('projects.items.title.tooLong', {
        max: WORK_ITEM_TITLE_MAX,
        count: characters(typed.trim()),
      })
    : t(TITLE_REASON[problem]);
};
