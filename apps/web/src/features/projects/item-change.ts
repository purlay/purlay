/**
 * What every place that changes a work item shares (D-364): asking and reading the list again either way, the server's
 * refusal said where it belongs, and the reason a title would be refused, said before anything is sent.
 */
import { useRef, useState, type ClipboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_TITLE_MAX, type CreateWorkItemRequest, type WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import type { MessageKey, Translate } from '../../i18n/types';
import { useToast } from '../../ui/toast';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';
import { SAID_WHILE_TYPING, characters, titleProblem, type TitleProblem } from './work-item-text';

/**
 * Whether Delete is offered on an item: to the one who made it and to the workspace's owners and admins, the rule the server
 * holds (`features/projects/work-items.ts`); anyone else is not shown the button.
 */
export const useCanDelete = (): ((item: Pick<WorkItem, 'createdBy'>) => boolean) => {
  const { user } = useSession();
  const role = useWorkspaceRole();
  const admin = role === 'owner' || role === 'admin';
  const canDelete = (item: Pick<WorkItem, 'createdBy'>): boolean =>
    admin || item.createdBy === user.id;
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

/** What an add row's title says while it is typed, and the way to send it. */
export interface NewTitle {
  readonly title: string;
  /** Why the title cannot be sent, under the row; null while nothing is wrong, or nothing has been tried yet. */
  readonly reason: string | null;
  readonly change: (typed: string) => void;
  readonly clear: () => void;
  /**
   * The title to send, taken out of the field at once, or null when it may not be sent: its reason is then said and the words
   * stay for the person to put right. The field is empty for the next title before the server answers, so what is typed while
   * one saves is never wiped by its answer (G0c CO-P1).
   */
  readonly take: () => string | null;
  /** A title the server refused, put back only into an empty field: what was typed since is never overwritten. */
  readonly giveBack: (asked: string) => void;
  /** The field's paste: a text of more than one line is refused and said, the field kept as it was (`linesIn`). */
  readonly paste: (event: ClipboardEvent<HTMLInputElement>) => void;
}

/**
 * The lines of a pasted text that hold something. A one-line field would run them together into one title (r5 Coord 1); more
 * than one is refused rather than cut, and making one item per line is bulk create's (G8b).
 */
const linesIn = (text: string): number =>
  text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '').length;

/**
 * An add row's title (G0a B2): what was pasted wrong is said as it stands, a title of only spaces once Enter is pressed, and an
 * empty one never, as Enter on an empty add row asks nothing. Typing again lets the tried reason go.
 */
export const useNewTitle = (t: Translate, begun = ''): NewTitle => {
  const [title, setTitle] = useState(begun);
  const [tried, setTried] = useState(false);
  // How many lines a refused paste held, said until the field changes; null when none was refused.
  const [pastedLines, setPastedLines] = useState<number | null>(null);
  return {
    title,
    reason:
      pastedLines !== null
        ? t('projects.items.title.lines', { count: pastedLines })
        : titleProblem(title) === 'empty'
          ? null
          : titleReason(t, title, tried),
    change: (typed): void => {
      setTitle(typed);
      setTried(false);
      setPastedLines(null);
    },
    clear: (): void => {
      setTitle('');
      setTried(false);
      setPastedLines(null);
    },
    take: (): string | null => {
      // A refused paste left the field as it was: what it holds is sent, or its own reason said.
      setPastedLines(null);
      setTried(true);
      if (titleProblem(title) !== null) return null;
      setTitle('');
      setTried(false);
      return title.trim();
    },
    paste: (event): void => {
      const lines = linesIn(event.clipboardData.getData('text/plain'));
      if (lines < 2) return;
      event.preventDefault();
      setPastedLines(lines);
    },
    giveBack: (asked): void => {
      setTitle((typed) => (typed === '' ? asked : typed));
    },
  };
};

/** How a made item's failure is said: the toast's words, and whether it reads as an error. */
export interface CreateFailure {
  readonly message: string;
  readonly tone?: 'error';
  /** A quieter line under it: the request's id (`requestDetail`). */
  readonly detail?: string;
}

/**
 * Makes an item from an add row's title, the one way every add row does it (the List's stage line, a Board column, New item, a
 * sub-item): the title is taken out of the field, sent, and the items read again once it is made; a refusal gives the title back
 * to an empty field and is said in the Projects toast. `saving` counts the titles on their way, so the row stays open to the next.
 */
export const useCreateItem = (
  title: NewTitle,
): {
  readonly saving: number;
  readonly create: (
    requestOf: (asked: string) => CreateWorkItemRequest,
    said: {
      readonly failed: (failure: unknown) => CreateFailure;
      /** What follows a made item, in place of reading the items again. */
      readonly made?: (item: WorkItem) => Promise<void>;
    },
  ) => void;
} => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { show } = useWorkToast();
  const [saving, setSaving] = useState(0);
  return {
    saving,
    create: (requestOf, said): void => {
      const asked = title.take();
      if (asked === null) return;
      setSaving((was) => was + 1);
      api
        .createWorkItem(workspace.id, requestOf(asked))
        .then(async (item) => {
          if (said.made !== undefined) await said.made(item);
          else await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        })
        .catch((failure: unknown) => {
          title.giveBack(asked);
          show(said.failed(failure));
        })
        .finally(() => {
          setSaving((was) => was - 1);
        });
    },
  };
};
