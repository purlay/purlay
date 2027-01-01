/**
 * A stage closed or reopened from the List (G0 M1, G0c): at once when nothing in it is open, else after asking what becomes of
 * the rest — shown, marked with the project's second done status, or moved to the next stage. The server decides; a refusal of
 * the stage is said under its heading, and one of an item moved on with the move.
 */
import { useMemo, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { isUnconfirmedMutation } from '../../../data/errors';
import { useI18n } from '../../../i18n/i18n-provider';
import { holdsAll } from '../conflict';
import { asUndo, duringChange, type UndoEnd } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { useWorkToast } from '../parts/work-toast';
import { useHeldItems } from '../project-store';
import { isContainer, stageType } from '../project-work';
import { useBulkChange, type BulkEnd } from './bulk-changes';
import { useProjectGround } from './bulk-ground';
import { moveStep, statusStep } from './bulk-steps';
import type { CloseStageDialog } from './close-stage-dialog';
import { inManualOrder } from './manual-order';
import { leftOutReason, noneWords, useDescribeRunFailure, useKeyOf, useNotDone } from './many-said';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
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

type Status = ProjectWork['project']['statuses'][number];

/** A stage closed or reopened, as its Undo finds it: `from` the status the person's change gave it, `back` the one before. */
interface StageSet {
  readonly stage: SnapshotItem;
  readonly from: Status;
  readonly back: Status;
  /** What became of its open items first, put back once it is open again to take them. */
  readonly rest: BulkEnd | undefined;
  /** What was said of the change: what is taken back is said by it, whatever became of the rest. */
  readonly said: string;
}

/**
 * Undo of a stage closed or reopened. One somebody has changed since stays as they put it, and is named; what became of its
 * items is put back all the same, as far as it can. Where the stage itself is not given back, its items wait: they are named
 * with why, and Retry asks for the whole again.
 */
const useStageUndo = (
  work: ProjectWork,
  actions: WorkActions,
): ((set: StageSet) => Promise<UndoEnd>) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const held = useHeldItems(work.project.id);
  const keyOf = useKeyOf(work.project);
  const describe = useDescribeRunFailure();
  const notDoneWords = useNotDone();
  const undo = async (set: StageSet): Promise<UndoEnd> => {
    const { stage, from, back, rest, said } = set;
    const key = keyOf(stage);
    // Somebody may have changed it since; with no screen on the project, nothing has read that.
    await held.readAgain('unwatched');
    const items = held.now();
    const now =
      items.length === 0
        ? { ...stage, statusId: from.id, state: from.category }
        : items.find((each) => each.id === stage.id);
    if (now === undefined || ![from, back].some(({ id }) => holdsAll(now, { statusId: id }))) {
      const reason = t(now === undefined ? 'projects.bulk.gone' : 'projects.bulk.changedSince');
      if (rest !== undefined && rest.keys.length > 0) await rest.undo({ stays: [{ key, reason }] });
      else
        show({
          tone: 'error',
          message: t('projects.bulk.noneUndone'),
          ...notDoneWords('undo', {
            refused: [{ key, reason }],
            left: [],
            unsure: [],
            stopped: '',
          }),
        });
      return 'said';
    }
    const request = { status: back.id };
    const shown = { statusId: back.id, state: back.category };
    const { undone, failure } = await new Promise<{ undone: ChangeEnd; failure: unknown }>(
      (resolve) => {
        asUndo(() => {
          actions.change(now, shown, request, (end, why) => {
            resolve({ undone: end, failure: why });
          });
        });
      },
    );
    if (rest === undefined || rest.keys.length === 0) {
      // A stage alone is refused beside its heading too, whose own button is there to press again.
      if (undone !== 'refused') return 'undone';
      show({
        tone: 'error',
        tag: `undo:${stage.id}`,
        message: t('projects.work.notPutBack', {
          item: key,
          reason: failure === undefined ? t('projects.bulk.changedSince') : describe(failure),
        }),
      });
      return 'said';
    }
    if (undone !== 'refused') await rest.undo({ said: () => said });
    else {
      const isUnsure = isUnconfirmedMutation(failure);
      show({
        tag: rest.tag,
        tone: 'error',
        message: t(noneWords('undo', { isUnsure, failure })),
        ...notDoneWords('undo', {
          refused: isUnsure
            ? []
            : [{ key, reason: leftOutReason(t, describe, failure, true, request) }],
          left: rest.keys,
          unsure: isUnsure ? [key] : [],
          stopped: t('projects.list.restWaits'),
        }),
        actionLabel: t('common.retry'),
        onAction: () => void undo(set),
      });
    }
    return 'said';
  };
  return undo;
};

/** What becomes of a stage's open items as it closes, and the stage itself marked done or open. */
const useStageChanges = ({
  work,
  actions,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
}): {
  readonly doneStatus: Status | undefined;
  readonly reopenStatus: Status | undefined;
  readonly restStatus: Status | undefined;
  readonly openUnderStage: (stage: SnapshotItem) => SnapshotItem[];
  readonly setStage: (stage: SnapshotItem, to: 'done' | 'open') => void;
  readonly markRestAndClose: (stage: SnapshotItem) => Promise<void>;
  readonly moveRestAndClose: (stage: SnapshotItem, next: SnapshotItem) => Promise<void>;
} => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const bulk = useBulkChange(useProjectGround(work, actions));
  const undo = useStageUndo(work, actions);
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
      // What became of the rest is this person's all the same, with an Undo of its own.
      if (end === 'refused' || (end === 'theirs' && rest !== undefined)) {
        rest?.say();
        return;
      }
      const said = {
        glyph: to === 'done' ? 'check' : 'refresh',
        message: t(to === 'done' ? 'projects.list.stageClosed' : 'projects.list.stageReopened', {
          stage: stage.title,
        }),
        ...(rest === undefined ? {} : { tag: rest.tag }),
        ...(rest?.words == null ? {} : { detail: rest.words }),
      } as const;
      if (back === undefined) show(said);
      else
        undoable.showTaken(end, said, () =>
          undo({ stage, from: status, back, rest, said: said.message }),
        );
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
    // One change to take back, from the first of the rest to the stage itself.
    await duringChange(async (change) => {
      const end = await change.part(() => bulk(items, step, said, { saidWithNext: true }));
      change.end(() => {
        if (end.undone.ids.length === 0) setStage(stage, 'done', end);
      });
    });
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
  list: { tree, toggle },
  open,
  measure,
  openStageLine,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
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
  } = useStageChanges({ work, actions });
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
        actions.view.current?.focusItem(first.id);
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
