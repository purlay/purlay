/**
 * What the views and the panel do on a project's screen (`WorkActions`), one object while the screen shows the project: the rows
 * are memoised over it (D-369), so each action reads the screen as it is when it is called, not as it was drawn.
 */
import { useMemo, useRef } from 'react';
import type { ProjectField } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { NO_PROJECT_ID } from './no-project';
import { useGo } from './screen-address';
import type { LiveLine } from './use-live-line';
import type { NewItems } from './use-new-items';
import { ITEM_PARAM, type OpenedItem } from './use-opened-item';
import type { ScreenViews } from './use-screen-views';
import type { ScreenWork } from './use-screen-work';
import type { WorkActions } from './views/project-views';
import { sortSentence } from './views/sort-words';

/** The view's own ways to its rows and groups, each set by the view once it is drawn. */
export type ViewHandles = Required<
  Pick<WorkActions, 'focusItem' | 'revealItem' | 'foldGroups' | 'stepItem' | 'showItem'>
>;

export const useViewHandles = (): ViewHandles => {
  const focusItem = useRef<ViewHandles['focusItem']['current']>(null);
  const revealItem = useRef<ViewHandles['revealItem']['current']>(null);
  const foldGroups = useRef<ViewHandles['foldGroups']['current']>(null);
  const stepItem = useRef<ViewHandles['stepItem']['current']>(null);
  const showItem = useRef<ViewHandles['showItem']['current']>(null);
  return useMemo(() => ({ focusItem, revealItem, foldGroups, stepItem, showItem }), []);
};

type ViewActions = Required<
  Pick<WorkActions, 'sortBy' | 'columnsBy' | 'groupBy' | 'lanesBy' | 'calcsBy' | 'say'>
>;

/** Changes of the view on screen from inside it, each said politely as the toolbar's own are. */
const useViewActions = (
  views: ScreenViews,
  fields: readonly ProjectField[],
  say: LiveLine['say'],
): ViewActions => {
  const { t } = useI18n();
  const latest = useRef({ change: views.change, fields, t });
  latest.current = { change: views.change, fields, t };
  return useMemo(
    () => ({
      say,
      sortBy: (sort): void => {
        latest.current.change({ sort });
        // The new order is said politely (spec §11), from the heads and from Sort alike.
        say(sortSentence(latest.current.t, sort, latest.current.fields));
      },
      columnsBy: (columns, words): void => {
        latest.current.change(columns);
        // A column moved, hidden or resized from its head is said politely, as Fields says its own (D-440).
        say(words);
      },
      groupBy: (grouping): void => {
        latest.current.change({ grouping });
      },
      lanesBy: (lanes, words): void => {
        latest.current.change({ lanes });
        // A column hidden or shown again is said politely, as a column of the List is (D-440).
        say(words);
      },
      calcsBy: (calcs, words): void => {
        latest.current.change({ calcs });
        // A calculation chosen under a field is said politely, as a column changed from its head is (D-440).
        say(words);
      },
    }),
    [say],
  );
};

export const useWorkActions = ({
  screen: { projectId, held, views, change, noteRefused, notes, changing },
  handles,
  say,
  open,
  finishAnyway,
  duplicate,
  saveAsTemplate,
  repeat,
  remind,
  newItems: { kind, container, row, dialog },
}: {
  readonly screen: Pick<
    ScreenWork,
    'projectId' | 'held' | 'views' | 'change' | 'noteRefused' | 'notes' | 'changing'
  >;
  readonly handles: ViewHandles;
  readonly say: LiveLine['say'];
  readonly open: OpenedItem['open'];
  /** The same function at every drawing. */
  readonly finishAnyway: WorkActions['finishAnyway'];
  /** The same function at every drawing. */
  readonly duplicate: NonNullable<WorkActions['duplicate']>;
  /** The same function at every drawing. */
  readonly saveAsTemplate: NonNullable<WorkActions['saveAsTemplate']>;
  /** The same function at every drawing. */
  readonly repeat: NonNullable<WorkActions['repeat']>;
  /** The same function at every drawing. */
  readonly remind: NonNullable<WorkActions['remind']>;
  readonly newItems: NewItems;
}): WorkActions => {
  const { fields } = held;
  const { clear: dismissNote, keep: keepNotes } = notes;
  const { movedBack } = changing;
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const go = useGo();
  const viewActions = useViewActions(views, fields, say);
  const latest = useRef({
    change,
    noteRefused,
    kind,
    container,
    go,
    navigate,
    slug: workspace.slug,
  });
  latest.current = { change, noteRefused, kind, container, go, navigate, slug: workspace.slug };
  const addsContainer = container !== undefined;
  const openRow = row.open;
  const makesItem = kind !== undefined;
  const openDialog = dialog.open;
  return useMemo(
    () => ({
      ...viewActions,
      ...handles,
      open,
      openLinked: (itemId, linkedProjectId): void => {
        if (linkedProjectId === projectId) {
          latest.current.go({ [ITEM_PARAM]: itemId });
          return;
        }
        latest.current.navigate(
          projectItemHref(latest.current.slug, linkedProjectId ?? NO_PROJECT_ID, itemId),
        );
      },
      change: (...asked): void => {
        // With no project read there is nothing to change; whoever asked is told, or an Undo would wait for good.
        if (latest.current.change === null) asked[3]?.('refused');
        else latest.current.change(...asked);
      },
      noteRefused: (...asked): void => {
        latest.current.noteRefused?.(...asked);
      },
      finishAnyway,
      duplicate,
      saveAsTemplate,
      repeat,
      remind,
      dismissNote,
      keepNotes,
      movedBack,
      ...(addsContainer
        ? {
            addContainer: (): void => {
              const type = latest.current.container;
              if (type !== undefined) openRow(type.id);
            },
          }
        : {}),
      ...(makesItem
        ? {
            newItem: (): void => {
              const type = latest.current.kind;
              if (type !== undefined) openDialog(type.id);
            },
          }
        : {}),
    }),
    [
      viewActions,
      handles,
      open,
      projectId,
      finishAnyway,
      duplicate,
      saveAsTemplate,
      repeat,
      remind,
      dismissNote,
      keepNotes,
      movedBack,
      addsContainer,
      openRow,
      makesItem,
      openDialog,
    ],
  );
};
