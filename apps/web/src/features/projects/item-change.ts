/**
 * What every place that makes or changes a work item shares (D-364): who may delete one, the way an add row makes one, and the
 * reason a title would be refused, said before anything is sent.
 */
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type RefObject,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  WORK_ITEMS_MADE_PER_REQUEST_MAX,
  WORK_ITEM_TITLE_MAX,
  type CreateWorkItemRequest,
  type WorkItem,
} from '@purlay/types';
import { keys } from '../../data/keys';
import type { MessageKey, Translate } from '../../i18n/types';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { useWorkToast } from './parts/work-toast';
import { useMakeItem } from './make-item';
import { useMakeList } from './make-list';
import { pastedListOf, type PastedList } from './pasted-list';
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
  /**
   * The field's paste. A one-line field would run several lines together into one title (r5 Coord 1), so it is kept as it was, and
   * the lines are asked about, or refused and said (`pasted-list.ts`, D-535).
   */
  readonly paste: (event: ClipboardEvent<HTMLInputElement>) => void;
  /** What an add line gives its field: what it holds, what it takes, and what is said of it (`TitleSaid`). */
  readonly field: TitleField;
  /** The pasted titles that wait for a yes: Enter then makes an item of each, and not of what the field holds. */
  readonly list: PastedTitles | null;
  /** Lets a pasted list go, unmade: Escape's first press. Whether there was one. */
  readonly dropList: () => boolean;
}

interface TitleField {
  readonly ref: RefObject<HTMLInputElement | null>;
  readonly value: string;
  readonly autoComplete: 'off';
  readonly onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly onPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  readonly 'aria-invalid'?: true;
  readonly 'aria-describedby'?: string;
}

/** A pasted list that waits to be made. */
interface PastedTitles {
  readonly titles: readonly string[];
  /** Asks again, once what was sent was not made. */
  readonly ask: () => void;
}

/** How much of a title a sentence quotes. */
const QUOTED_MAX = 40;
const quoted = (title: string): string => {
  const letters = Array.from(title);
  return letters.length <= QUOTED_MAX ? title : `${letters.slice(0, QUOTED_MAX).join('').trim()}…`;
};

/** What is said of a pasted list that is not asked about: that it is one, that it is too long, or which line is no title. */
const listReason = (t: Translate, list: PastedList, lists: 'asked' | 'refused'): string | null => {
  if (lists === 'refused') return t('projects.items.title.lines', { count: list.count });
  if (list.kind === 'titles') return null;
  if (list.kind === 'tooMany')
    return t('projects.lines.tooMany', {
      count: list.count,
      max: WORK_ITEMS_MADE_PER_REQUEST_MAX,
    });
  return t('projects.lines.refused', {
    line: list.line,
    title: quoted(list.title),
    reason: titleReason(t, list.title, true) ?? '',
  });
};

/**
 * An add row's title (G0a B2): what was pasted wrong is said as it stands, a title of only spaces once Enter is pressed, and an
 * empty one never, as Enter on an empty add row asks nothing. Typing again lets the tried reason go.
 */
export const useNewTitle = (
  t: Translate,
  begun = '',
  /** Whether several lines pasted are asked about, or refused: New item's window makes one item, with all that is chosen there. */
  lists: 'asked' | 'refused' = 'asked',
): NewTitle => {
  const [title, setTitle] = useState(begun);
  const [tried, setTried] = useState(false);
  // The several lines pasted last, asked about or refused until the field changes.
  const [pasted, setPasted] = useState<PastedList | null>(null);
  const letGo = (): void => {
    setPasted(null);
  };
  const ref = useRef<HTMLInputElement>(null);
  const saidId = useId();
  const change = (typed: string): void => {
    setTitle(typed);
    setTried(false);
    letGo();
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>): void => {
    const list = pastedListOf(event.clipboardData.getData('text/plain'));
    if (list === null) return;
    event.preventDefault();
    setPasted(list);
  };
  const reason =
    pasted !== null
      ? listReason(t, pasted, lists)
      : titleProblem(title) === 'empty'
        ? null
        : titleReason(t, title, tried);
  const list = lists === 'asked' && pasted?.kind === 'titles' ? pasted : null;
  return {
    title,
    reason,
    change,
    paste,
    field: {
      ref,
      value: title,
      autoComplete: 'off',
      onChange: (event): void => {
        change(event.target.value);
      },
      onPaste: paste,
      ...(reason === null ? {} : { 'aria-invalid': true }),
      ...(reason === null && list === null ? {} : { 'aria-describedby': saidId }),
    },
    clear: (): void => {
      setTitle('');
      setTried(false);
      letGo();
    },
    take: (): string | null => {
      // A refused paste left the field as it was: what it holds is sent, or its own reason said.
      letGo();
      setTried(true);
      if (titleProblem(title) !== null) return null;
      setTitle('');
      setTried(false);
      return title.trim();
    },
    list:
      list === null
        ? null
        : {
            titles: list.titles,
            ask: (): void => {
              // What was pasted since is not written over.
              setPasted((since) => since ?? list);
            },
          },
    dropList: (): boolean => {
      letGo();
      return list !== null;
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
  readonly tag?: string;
}

/**
 * Makes an item from an add row's title, the one way every add row does it (the List's stage line, a Board column, New item, a
 * sub-item): the title is taken out of the field, sent, and the items read again once it is made; a refusal gives the title back
 * to an empty field and is said in the Projects toast. `saving` counts the titles on their way, so the row stays open to the next.
 * With a pasted list waiting for a yes, this is the yes: an item of each of its titles, made as one (`make-list.ts`, D-535).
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
      /** What follows a list's items, in the same way. */
      readonly listMade?: (items: readonly WorkItem[]) => Promise<void>;
    },
  ) => void;
  /** The same for what an item is made with besides its own fields: a template's (D-516). */
  readonly createBy: <Made>(
    make: (asked: string) => Promise<Made>,
    said: {
      readonly failed: (failure: unknown) => CreateFailure;
      readonly made: (made: Made) => Promise<void>;
    },
  ) => void;
} => {
  const makeItem = useMakeItem();
  const makeList = useMakeList();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { show } = useWorkToast();
  const [saving, setSaving] = useState(0);
  const createBy = <Made>(
    make: (asked: string) => Promise<Made>,
    said: {
      readonly failed: (failure: unknown) => CreateFailure;
      readonly made: (made: Made) => Promise<void>;
    },
  ): void => {
    const asked = title.take();
    if (asked === null) return;
    setSaving((was) => was + 1);
    make(asked)
      .then(said.made)
      .catch((failure: unknown) => {
        title.giveBack(asked);
        show(said.failed(failure));
      })
      .finally(() => {
        setSaving((was) => was - 1);
      });
  };
  const readAgain = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };
  const createList = (
    list: PastedTitles,
    requestOf: (asked: string) => CreateWorkItemRequest,
    made: (items: readonly WorkItem[]) => Promise<void>,
  ): void => {
    title.dropList();
    setSaving((was) => was + 1);
    void makeList(list.titles.map(requestOf), made)
      .then((isMade) => {
        if (!isMade) list.ask();
      })
      .finally(() => {
        setSaving((was) => was - 1);
      });
  };
  return {
    saving,
    createBy,
    create: (requestOf, said): void => {
      if (title.list !== null) {
        createList(title.list, requestOf, said.listMade ?? readAgain);
        return;
      }
      createBy(async (asked) => await makeItem(requestOf(asked)), {
        failed: said.failed,
        made: said.made ?? readAgain,
      });
    },
  };
};
