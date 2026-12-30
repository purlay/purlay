/**
 * What can be done to a work item, said once (D-417): the item's ⋯ menu, its context menu (a right click, Shift+F10 or the
 * ContextMenu key) and the palette's item actions all draw from this list, so an action is named, ordered, keyed, offered and
 * refused the same wherever it is. Pure: what it offers is decided from facts, and what it does is what the place that asks
 * hands it (`ItemActionRuns`), so it reads no store, sends no request and draws nothing.
 *
 * - **An action the place does not offer, or the person may not take, is absent**, never shown refused: a reader (a guest, an
 *   archived project) has Open and the copies alone, a guest Remind me too, which changes nothing of the item. One that is theirs but cannot run now is there, off, with its
 *   reason where it has one (Assign to me on what is theirs already; Move up while the view hides the manual order).
 * - **One item or the rows chosen**: with several, what concerns one item only (Open, Change due date, a place, a step) is
 *   absent, and the rest act on them all.
 * - **A field's own picker is not in the menus** (Status…, Priority…, Assignee…, Labels…, Estimate…, D-531): the bar, the card, the
 *   cell and the panel have it. ⌘K alone hands their runs, so a menu does not grow by them.
 * - **The order is fixed**: what concerns the item, then where it is, then what cannot be taken back.
 */
import { ITEM_TEMPLATE_ITEMS_UNDER_MAX, WORK_ITEM_DEPTH_MAX } from '@purlay/types';
import type { Translate } from '../../i18n/types';
import { FIELD_KEYS } from './keys';
import type { WorkGlyphName } from './parts/work-glyph';

/** What changes one of an item's fields, offered to ⌘K alone (D-531). */
export type FieldActionId =
  'set-status' | 'set-priority' | 'set-assignee' | 'set-labels' | 'set-estimate';

export type ItemActionId =
  | 'open'
  | 'mark-done'
  | 'assign-me'
  | 'change-due'
  | FieldActionId
  | 'copy-id'
  | 'copy-link'
  | 'copy-branch'
  | 'copy-markdown'
  | 'duplicate'
  | 'duplicate-with-sub-items'
  | 'repeat'
  | 'remind'
  | 'save-as-template'
  | 'add-sub-item'
  | 'move-to-place'
  | 'move-to-section'
  | 'move-up'
  | 'move-down'
  | 'delete';

/** The menu's groups, a line between each: the item itself, where it is, what cannot be taken back. */
type ItemActionGroup = 'item' | 'place' | 'end';

/** On, or off with the reason said beside it (`null`: off with nothing to explain, as Move up at the first place). */
type ItemActionState =
  { readonly on: true } | { readonly on: false; readonly reason: string | null };

export interface ItemAction {
  readonly id: ItemActionId;
  readonly group: ItemActionGroup;
  readonly label: string;
  readonly glyph: WorkGlyphName;
  /** The key that does it where the item has the focus, as the menu prints it at the item's end. */
  readonly shortcut: string | null;
  /** Other words ⌘K finds it by. */
  readonly keywords?: readonly string[];
  readonly state: ItemActionState;
  /**
   * It opens something with a field (a picker, the panel at a field): run once the menu that offered it has gone, so the menu's
   * return of focus does not close what it opened.
   */
  readonly afterClose: boolean;
  readonly danger: boolean;
  /** One of the copies: a menu with room beside it holds them under one entry, Copy (D-529); ⌘K lists each. */
  readonly copy: boolean;
  readonly run: () => void;
}

/** What the person may do to an item, as the server decides it (design §6.11). */
export interface ItemRights {
  readonly edit: boolean;
  readonly addUnder: boolean;
  readonly move: boolean;
  readonly step: boolean;
  readonly delete: boolean;
  /** Make a copy of it (D-526). */
  readonly duplicate: boolean;
  /** Set it to repeat, or change how it does (D-521). */
  readonly repeat: boolean;
  /** Be reminded of it oneself (D-522). */
  readonly remind: boolean;
  /** Keep it as a template of its project (D-516). */
  readonly template: boolean;
}

/** What one project item's rights are worked out from. */
export interface ProjectItemRules {
  /** The person may change the project's items (not a guest, not an archived project). */
  readonly edit: boolean;
  /** The person leads the project or administers the workspace: a stage is theirs to move and delete. */
  readonly containers: boolean;
  /** Its project is archived: nothing on it is told. */
  readonly archived: boolean;
  /** The item belongs to a project: nothing sits under an item in no project, which has no manual order either. */
  readonly inProject: boolean;
  readonly container: boolean;
  readonly depth: number;
  readonly open: boolean;
  /** The person made it or administers the workspace: a member deletes only what they made. */
  readonly deletable: boolean;
}

export const projectItemRights = (rules: ProjectItemRules): ItemRights => {
  // A stage is the lead's or an admin's to move and to delete; its other fields are anyone's.
  const governs = !rules.container || rules.containers;
  return {
    edit: rules.edit,
    addUnder: rules.edit && rules.inProject && rules.depth < WORK_ITEM_DEPTH_MAX && rules.open,
    // A container is only ever at the top.
    move: rules.edit && governs && !rules.container && rules.inProject,
    step: rules.edit && governs && rules.inProject,
    delete: rules.edit && governs && rules.deletable,
    // Making a stage is its gatekeeper's, and so is copying one, or having one made again.
    duplicate: rules.edit && governs,
    repeat: rules.edit && governs && rules.inProject,
    // Changes nothing of the item: a reader's too.
    remind: rules.open && !rules.archived,
    template: rules.edit && rules.containers && rules.inProject,
  };
};

/** Rights over the rows chosen: each right only where every one of them grants it. */
export const everyRight = (each: readonly ItemRights[]): ItemRights => ({
  edit: each.length > 0 && each.every((rights) => rights.edit),
  addUnder: each.length > 0 && each.every((rights) => rights.addUnder),
  move: each.length > 0 && each.every((rights) => rights.move),
  step: each.length > 0 && each.every((rights) => rights.step),
  delete: each.length > 0 && each.every((rights) => rights.delete),
  duplicate: each.length > 0 && each.every((rights) => rights.duplicate),
  repeat: each.length > 0 && each.every((rights) => rights.repeat),
  remind: each.length > 0 && each.every((rights) => rights.remind),
  template: each.length > 0 && each.every((rights) => rights.template),
});

export interface ItemActionFacts {
  /** How many items it acts on: one, or the rows chosen. */
  readonly count: number;
  readonly rights: ItemRights;
  /** Every item is the viewer's already: Assign to me is off, and says so. */
  readonly mine: boolean;
  /** Every item is finished already: Mark done is off. */
  readonly done?: boolean;
  /** How many items are under it, on every level: Duplicate with sub-items is there where there are some. */
  readonly under?: number;
  /** Its project has no label to choose: Labels… is off, and says so. */
  readonly noLabels?: boolean;
  /** Where Move up and Move down can go, and why neither can while the view hides its manual order. */
  readonly step?: { readonly up: boolean; readonly down: boolean; readonly refusal: string | null };
  /** What Move to… says: a project's stage type (Move to stage…), or Move under… where it has none. */
  readonly moveLabel?: string;
  /** Alt+↑ printed as a Mac prints it (⌥↑), or Alt+↑. */
  readonly stepKeys?: { readonly up: string; readonly down: string };
}

/** What the place does for each action it offers; one it leaves out is not offered there. */
export type ItemActionRuns = Partial<Readonly<Record<ItemActionId, () => void>>>;

const ON: ItemActionState = { on: true };

const stateOf = (on: boolean, reason: string | null = null): ItemActionState =>
  on ? ON : { on: false, reason };

/** Puts an action in the list, where it is offered and the place does it. */
type Offer = (
  id: ItemActionId,
  offered: boolean,
  look: Omit<ItemAction, 'id' | 'run' | 'state' | 'afterClose' | 'danger' | 'copy' | 'shortcut'> &
    Partial<Pick<ItemAction, 'state' | 'afterClose' | 'danger' | 'copy' | 'shortcut'>>,
) => void;

/** Duplicate, and with sub-items where there are some: off past as many as one request makes, which refuses more (D-526). */
const offerDuplicates = (
  offer: Offer,
  { count, rights, under = 0 }: ItemActionFacts,
  t: Translate,
): void => {
  const offered = count === 1 && rights.duplicate;
  offer('duplicate', offered, {
    group: 'item',
    label: t('projects.menu.duplicate'),
    glyph: 'duplicate',
  });
  offer('duplicate-with-sub-items', offered && under > 0, {
    group: 'item',
    label: t('projects.menu.duplicateUnder'),
    glyph: 'duplicate',
    state: stateOf(
      under <= ITEM_TEMPLATE_ITEMS_UNDER_MAX,
      t('projects.menu.duplicateTooMany', { max: ITEM_TEMPLATE_ITEMS_UNDER_MAX }),
    ),
  });
};

/** The fields ⌘K changes (D-531), for one item or the rows chosen; an estimate is given to one item at a time (D-511). */
const offerFields = (
  offer: Offer,
  { count, rights, noLabels }: ItemActionFacts,
  t: Translate,
): void => {
  offer('set-status', rights.edit, {
    group: 'item',
    label: t('projects.menu.setStatus'),
    glyph: 'task',
    shortcut: FIELD_KEYS.status,
  });
  offer('set-priority', rights.edit, {
    group: 'item',
    label: t('projects.menu.setPriority'),
    glyph: 'signal',
    shortcut: FIELD_KEYS.priority,
  });
  offer('set-assignee', rights.edit, {
    group: 'item',
    label: t('projects.menu.setAssignee'),
    glyph: 'user',
    shortcut: FIELD_KEYS.assignee,
  });
  offer('set-labels', rights.edit, {
    group: 'item',
    label: t('projects.menu.setLabels'),
    glyph: 'tag',
    shortcut: FIELD_KEYS.labels,
    state: stateOf(noLabels !== true, t('projects.menu.noLabelsYet')),
  });
  offer('set-estimate', count === 1 && rights.edit, {
    group: 'item',
    label: t('projects.menu.setEstimate'),
    glyph: 'clock',
    shortcut: FIELD_KEYS.estimate,
    afterClose: true,
  });
};

/** The actions a place offers for one item or the rows chosen, in the menu's order. */
export const itemActions = (
  facts: ItemActionFacts,
  runs: ItemActionRuns,
  t: Translate,
): readonly ItemAction[] => {
  const one = facts.count === 1;
  const { rights } = facts;
  const out: ItemAction[] = [];
  const offer: Offer = (id, offered, look) => {
    const run = runs[id];
    if (run === undefined || !offered) return;
    out.push({
      id,
      run,
      state: ON,
      afterClose: false,
      danger: false,
      copy: false,
      shortcut: null,
      ...look,
    });
  };
  offer('open', one, {
    group: 'item',
    label: t('projects.list.open'),
    glyph: 'arrow-right',
    shortcut: '↵',
  });
  offer('mark-done', rights.edit, {
    group: 'item',
    label: t('projects.mine.markDone'),
    glyph: 'check',
    state: stateOf(facts.done !== true),
  });
  offer('assign-me', rights.edit, {
    group: 'item',
    label: t('projects.list.assignMe'),
    glyph: 'user',
    shortcut: 'I',
    state: stateOf(!facts.mine, t('projects.list.assignedToYou')),
  });
  offer('change-due', one && rights.edit, {
    group: 'item',
    label: t('projects.menu.changeDue'),
    glyph: 'calendar',
    shortcut: 'D',
    keywords: t('projects.menu.dueWords').split(', '),
    afterClose: true,
  });
  offerFields(offer, facts, t);
  offer('copy-id', true, {
    group: 'item',
    label: t(one ? 'projects.menu.copyId' : 'projects.menu.copyIds'),
    glyph: 'hash',
    copy: true,
  });
  offer('copy-link', true, {
    group: 'item',
    label: t(one ? 'projects.list.copyLink' : 'projects.menu.copyLinks'),
    glyph: 'link',
    copy: true,
  });
  // A branch is of one item, and several descriptions would be as many reads (D-524).
  offer('copy-branch', one, {
    group: 'item',
    label: t('projects.menu.copyBranch'),
    glyph: 'branch',
    copy: true,
  });
  offer('copy-markdown', one, {
    group: 'item',
    label: t('projects.menu.copyMarkdown'),
    glyph: 'copy',
    copy: true,
  });
  offerDuplicates(offer, facts, t);
  offer('repeat', one && rights.repeat, {
    group: 'item',
    label: t('projects.itemRepeats.open'),
    glyph: 'repeat',
    afterClose: true,
  });
  offer('remind', one && rights.remind, {
    group: 'item',
    label: t('projects.itemReminders.open'),
    glyph: 'reminder',
    afterClose: true,
  });
  offer('save-as-template', one && rights.template, {
    group: 'item',
    label: t('projects.itemTemplates.saveAsTemplate'),
    glyph: 'template',
    afterClose: true,
  });
  offer('add-sub-item', one && rights.addUnder, {
    group: 'place',
    label: t('projects.panel.addChild'),
    glyph: 'sub',
    afterClose: true,
  });
  offer('move-to-place', one && rights.move, {
    group: 'place',
    label: facts.moveLabel ?? t('projects.panel.moveUnder'),
    glyph: 'move',
    afterClose: true,
  });
  // Placing an item in one's own sections changes nothing of the item: a reader places theirs too.
  offer('move-to-section', one, {
    group: 'place',
    label: t('projects.mine.moveTo'),
    glyph: 'move',
    shortcut: 'M',
    afterClose: true,
  });
  const step = facts.step ?? { up: false, down: false, refusal: null };
  offer('move-up', one && rights.step, {
    group: 'place',
    label: t('projects.menu.moveUp'),
    glyph: 'arrow-up',
    shortcut: facts.stepKeys?.up ?? null,
    state: stateOf(step.refusal === null && step.up, step.refusal),
  });
  offer('move-down', one && rights.step, {
    group: 'place',
    label: t('projects.menu.moveDown'),
    glyph: 'arrow-down',
    shortcut: facts.stepKeys?.down ?? null,
    state: stateOf(step.refusal === null && step.down, step.refusal),
  });
  offer('delete', rights.delete, {
    group: 'end',
    label: t('projects.list.delete'),
    glyph: 'trash',
    danger: true,
  });
  return out;
};
