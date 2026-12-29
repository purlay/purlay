/**
 * A stage closed or reopened from the List (G0 M1, G0c): at once when nothing in it is open, else after asking what becomes of
 * the rest — shown, marked with the project's second done status, or moved to the next stage. The server decides; a refusal of
 * the stage is said under its heading, and one of an item moved on with the move.
 */
import { useMemo, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { isContainer, stageType } from '../project-work';
import { useBulkChange, type BulkEnd } from './bulk-changes';
import { moveStep, statusStep } from './bulk-steps';
import type { CloseStageDialog } from './close-stage-dialog';
import { inManualOrder } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';
import type { StageActions } from './stage-cell';
import type { ListFolds } from './use-list-folds';
import type { ListLines } from './use-list-lines';

/** Every open item under the stage, at any depth, in the project as it is now (a filter hides none of them). */
const openUnder = (items: readonly SnapshotItem[], stage: SnapshotItem): SnapshotItem[] => {
  const under = new Set([stage.id]);
  const found: SnapshotItem[] = [];
  // Parents come before their children in no order the snapshot promises: walked until nothing more is found.
  for (let grew = true; grew;) {
    grew = false;
    for (const item of items) {
      if (item.parentId === null || under.has(item.id) || !under.has(item.parentId)) continue;
      under.add(item.id);
      grew = true;
      if (item.state === 'open') found.push(item);
    }
  }
  return found;
};

/** An epic's or a milestone's heading says Close epic, not Close stage (G0c PM-10); null for the shipped stage's own words. */
const containerNounOf = (project: ProjectWork['project'], locale: string): string | null => {
  const container = stageType(project);
  if (container === undefined || container.glyph === 'stage') return null;
  return locale.startsWith('en') ? container.name.toLocaleLowerCase('en') : container.name;
};

export interface StageClose {
  /** What a stage's heading does: the same functions for every render. */
  readonly stageActions: StageActions;
  readonly canClose: boolean;
  readonly canReopen: boolean;
  /** What a container is called in Close and Reopen; null for a stage's own words. */
  readonly noun: string | null;
  /** The question asked before a stage with open items closes, while it is asked. */
  readonly dialog: React.ComponentProps<typeof CloseStageDialog> | null;
}

/** What becomes of a stage's open items as it closes, and the stage itself marked done or open. */
const useStageChanges = ({
  work,
  actions,
  itemsNow,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly itemsNow: () => readonly SnapshotItem[];
}): {
  readonly doneStatus: ProjectWork['project']['statuses'][number] | undefined;
  readonly reopenStatus: ProjectWork['project']['statuses'][number] | undefined;
  readonly restStatus: ProjectWork['project']['statuses'][number] | undefined;
  readonly openUnderStage: (stage: SnapshotItem) => SnapshotItem[];
  readonly setStage: (stage: SnapshotItem, to: 'done' | 'open') => void;
  readonly markRestAndClose: (stage: SnapshotItem) => Promise<void>;
  readonly moveRestAndClose: (stage: SnapshotItem, next: SnapshotItem) => Promise<void>;
} => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const bulk = useBulkChange(work, actions);
  const doneStatus = work.project.statuses.find((status) => status.category === 'done');
  // A stage reopened starts again at the first open status, as a new item does.
  const reopenStatus = work.project.statuses.find((status) => status.category === 'open');
  // A project's second way of being done (its "Not needed"), the last of its done statuses after the first: what the rest of
  // a stage can be marked with before it closes (G0c). The same rule the refusal's words follow (`refusalOf`).
  const doneStatuses = work.project.statuses.filter((status) => status.category === 'done');
  const restStatus = doneStatuses.length > 1 ? doneStatuses.at(-1) : undefined;
  /**
   * A stage closed or reopened (G0 M1): shown at once, said with its Undo once the server takes it — the gate is the lead's or
   * an admin's, so a refusal is said under the heading instead, and nothing claims it changed. A close that first marked the
   * rest or moved it on (`rest`) says so in the one toast, whose Undo puts them back once the stage is open again to take them;
   * refused, what became of the rest is said on its own, as it stands.
   */
  const setStage = (stage: SnapshotItem, to: 'done' | 'open', rest?: BulkEnd): void => {
    const status = to === 'done' ? doneStatus : reopenStatus;
    const back = to === 'done' ? reopenStatus : doneStatus;
    if (status === undefined) return;
    actions.change(stage, { statusId: status.id, state: to }, { status: status.id }, (end) => {
      if (end !== 'accepted') {
        rest?.say();
        return;
      }
      show({
        glyph: to === 'done' ? 'check' : 'refresh',
        message: t(to === 'done' ? 'projects.list.stageClosed' : 'projects.list.stageReopened', {
          stage: stage.title,
        }),
        ...(rest === undefined ? {} : { tag: rest.tag }),
        ...(rest?.words == null ? {} : { detail: rest.words }),
        ...(back === undefined
          ? {}
          : {
              actionLabel: t('projects.board.undo'),
              onAction: (): void => {
                const now = itemsNow().find((each) => each.id === stage.id);
                actions.change(
                  now ?? { ...stage, statusId: status.id, state: to },
                  { statusId: back.id, state: back.category },
                  { status: back.id },
                  (undone) => {
                    // Open again, it takes back what it can: one somebody changed since stays as they put it, and is named.
                    if (undone === 'accepted' && rest !== undefined && rest.words !== null)
                      void rest.undo();
                  },
                );
              },
            }),
      });
    });
  };
  /**
   * The rest changed together, then the stage closed. One refused is named with the others, which go on past it, and the stage
   * stays open, as the server would keep it; so it does when the run stops on the way.
   */
  const closeAfter = async (
    stage: SnapshotItem,
    ...rest: readonly [...Parameters<typeof bulk>]
  ): Promise<void> => {
    const [items, step, said] = rest;
    const end = await bulk(items, step, said, { saidWithNext: true });
    if (end.notChanged === 0) setStage(stage, 'done', end);
  };
  const openUnderStage = (stage: SnapshotItem): SnapshotItem[] =>
    openUnder(work.allItems ?? work.items, stage);
  return {
    doneStatus,
    reopenStatus,
    restStatus,
    openUnderStage,
    setStage,
    /** The rest marked with the project's second done status, then the stage closed. */
    markRestAndClose: async (stage): Promise<void> => {
      if (restStatus === undefined) return;
      await closeAfter(stage, openUnderStage(stage), statusStep(restStatus), (count) =>
        t('projects.bulk.moved', { count, status: restStatus.name }),
      );
    },
    /** Its open items one level under it moved to the next stage in their order, with what is under them; then it is closed. */
    moveRestAndClose: async (stage, next): Promise<void> => {
      const all = work.allItems ?? work.items;
      const open = openUnderStage(stage).filter((item) => item.parentId === stage.id);
      await closeAfter(
        stage,
        inManualOrder(open),
        (item) => moveStep(all, item, next.id),
        (count) => t('projects.bulk.movedUnder', { count, place: next.title }),
      );
    },
  };
};

export const useStageClose = ({
  work,
  actions,
  itemsNow,
  list: { tree, toggle },
  open,
  measure,
  openStageLine,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly list: ListLines;
  readonly open: ListFolds['open'];
  readonly measure: () => void;
  readonly openStageLine: (stageId: string) => void;
}): StageClose => {
  const { locale } = useI18n();
  const {
    doneStatus,
    reopenStatus,
    restStatus,
    openUnderStage,
    setStage,
    markRestAndClose,
    moveRestAndClose,
  } = useStageChanges({ work, actions, itemsNow });
  const [closing, setClosing] = useState<{
    readonly stage: SnapshotItem;
    readonly open: number;
  } | null>(null);
  /** The stage after this one in the plan's order that is still open: where its open items can go. */
  const nextStageOf = (stage: SnapshotItem): SnapshotItem | undefined => {
    const stages = tree.roots.filter((root) => isContainer(work.project, root));
    return stages.slice(stages.indexOf(stage) + 1).find((each) => each.state === 'open');
  };
  /** The stage opened down to every open item in it, the first of them in view. */
  const showOpen = (stage: SnapshotItem): void => {
    const rest = openUnderStage(stage);
    measure();
    for (const id of new Set([stage.id, ...rest.map((item) => item.parentId ?? stage.id)]))
      toggle(id, true);
    const first = rest[0];
    if (first !== undefined) {
      window.requestAnimationFrame(() => {
        actions.focusItem.current?.(first.id);
      });
    }
  };
  const reopen = (stage: SnapshotItem): void => {
    setStage(stage, 'open');
  };
  const latest = useRef({ open, reopen, measure, toggle, openStageLine });
  latest.current = { open, reopen, measure, toggle, openStageLine };
  const stageActions = useMemo(
    (): StageActions => ({
      toggle: (line, to): void => {
        latest.current.open(line, to);
      },
      reopen: (stage): void => {
        latest.current.reopen(stage);
      },
      close: (stage, left): void => {
        setClosing({ stage, open: left });
      },
      add: (line): void => {
        // An empty stage has nothing to open, but its add line is drawn only while it is open.
        if (!line.expanded) {
          latest.current.measure();
          latest.current.toggle(line.item.id, true);
        }
        latest.current.openStageLine(line.item.id);
      },
    }),
    [],
  );
  return {
    stageActions,
    canClose: doneStatus !== undefined,
    canReopen: reopenStatus !== undefined,
    noun: containerNounOf(work.project, locale),
    dialog:
      closing === null
        ? null
        : {
            choice: {
              stage: closing.stage.title,
              open: closing.open,
              rest: restStatus?.name ?? null,
              next: nextStageOf(closing.stage)?.title ?? null,
            },
            onCancel: (): void => {
              setClosing(null);
            },
            onClose: (): void => {
              setClosing(null);
              setStage(closing.stage, 'done');
            },
            onShow: (): void => {
              setClosing(null);
              showOpen(closing.stage);
            },
            onMarkRest: (): void => {
              setClosing(null);
              void markRestAndClose(closing.stage);
            },
            onMoveToNext: (): void => {
              const next = nextStageOf(closing.stage);
              setClosing(null);
              if (next !== undefined) void moveRestAndClose(closing.stage, next);
            },
          },
  };
};
