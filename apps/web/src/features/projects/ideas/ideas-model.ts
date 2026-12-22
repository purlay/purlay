/**
 * What Fikirler's screens show, read off the ideas the server answers (D-450): pure, so the rules are tested without a page.
 *
 * - **The address** holds the tab, the order, the filters, the open idea and the capture dialog, so a reload, a notice and Back
 *   land where the person was.
 * - **Groups**: Bekleyen in New then Evaluating, Kararlar in Yap, Sonra, Hayır, each in the order the server read them;
 *   Fikirden ürüne's road is `lifecycle-model.ts`.
 * - **The trace** (İz): six steps from New to Yayında, the passed ones grey, the current one dark, a Sonra amber, a Hayır red,
 *   a shipped idea green.
 * - **The score**: three steps each of Impact, Effort and Confidence, sent together; a digit names one step (D-452).
 * - **Capture**: the draft a dialog holds, and the request it becomes.
 */
import {
  IDEA_ENVIRONMENT_MAX,
  IDEA_NOTE_MAX,
  IDEA_STEP_MAX,
  IDEA_STEPS_MAX,
  IDEA_TITLE_MAX,
  ideaScore,
  ideaStage,
  type CaptureIdeaRequest,
  type Idea,
  type IdeaDecision,
  type IdeaKind,
  type IdeaLevel,
  type IdeaSeverity,
  type IdeaSort,
  type IdeaSource,
  type IdeaStage,
  type ScoreIdeaRequest,
  type UpdateIdeaRequest,
} from '@purlay/types';
import { IDEA_PARAM } from '../../../router/project-addresses';
import { characters } from '../work-item-text';

/** The tabs: what awaits a decision, what was decided, and the road from idea to product (Fikirden ürüne). */
export const IDEA_TABS = ['awaiting', 'decided', 'lifecycle'] as const;
export type IdeaTab = (typeof IDEA_TABS)[number];
/** The tabs that list ideas in groups of their status or decision, with filters and an order to choose. */
export type IdeaListTab = Exclude<IdeaTab, 'lifecycle'>;

/** The orders the list offers, in the menu's order (spec §2). */
export const IDEA_SORT_CHOICES: readonly IdeaSort[] = ['score', 'severity', 'votes', 'newest'];
/** The sources a filter offers: those a capture of this release can have. */
export const IDEA_SOURCE_CHOICES: readonly IdeaSource[] = ['web', 'phone', 'chat'];

/**
 * Bekleyen reads by score (a tie by severity); Kararlar by when, newest first. Fikirden ürüne is every idea, newest first, and
 * groups them by where they stand: it has no order or filter to choose (the approved design draws it with no toolbar).
 */
const DEFAULT_SORT: Readonly<Record<IdeaTab, IdeaSort>> = {
  awaiting: 'score',
  decided: 'newest',
  lifecycle: 'newest',
};

const TAB = 'tab';
const SORT = 'sort';
const KIND = 'kind';
const SOURCE = 'source';
const NEW = 'new';
const NEW_IDEA = 'idea';
const REVIEW = 'review';
const REVIEWING = '1';
const CONVERT = 'convert';
const CONVERT_TO_WORK = 'work';

export interface IdeasAddress {
  readonly tab: IdeaTab;
  readonly sort: IdeaSort;
  readonly kind: IdeaKind | null;
  readonly source: IdeaSource | null;
  readonly ideaId: string | null;
  /** The capture dialog is open (`?new=idea`). */
  readonly capture: boolean;
  /** The review session (Gözden geçir) is open over the tab (`?review=1`). */
  readonly review: boolean;
  /** The open idea's convert dialog is open (`?convert=work`), never without an idea. */
  readonly convert: boolean;
}

/** Whether a tab lists ideas by their groups with filters and an order, as Bekleyen and Kararlar do. */
export const isListTab = (tab: IdeaTab): tab is IdeaListTab => tab !== 'lifecycle';

const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneOf = <T extends string>(choices: readonly T[], value: string | null): T | null =>
  choices.find((choice) => choice === value) ?? null;

/** The address read: anything that is not one of the choices is the default, an id that is not an id is no idea. */
export const readIdeasAddress = (search: string): IdeasAddress => {
  const params = new URLSearchParams(search);
  const tab = oneOf(IDEA_TABS, params.get(TAB)) ?? 'awaiting';
  const idea = params.get(IDEA_PARAM);
  const listed = isListTab(tab);
  const ideaId = idea !== null && ID_SHAPE.test(idea) ? idea.toLowerCase() : null;
  return {
    tab,
    sort: (listed ? oneOf(IDEA_SORT_CHOICES, params.get(SORT)) : null) ?? DEFAULT_SORT[tab],
    kind: listed ? oneOf<IdeaKind>(['idea', 'bug'], params.get(KIND)) : null,
    source: listed ? oneOf(IDEA_SOURCE_CHOICES, params.get(SOURCE)) : null,
    ideaId,
    capture: params.get(NEW) === NEW_IDEA,
    review: params.get(REVIEW) === REVIEWING,
    convert: ideaId !== null && params.get(CONVERT) === CONVERT_TO_WORK,
  };
};

/** The query of an address, defaults left out, so the plain place is `projects/ideas` with nothing after it. */
export const ideasSearch = (address: IdeasAddress): string => {
  const params = new URLSearchParams();
  if (address.tab !== 'awaiting') params.set(TAB, address.tab);
  if (address.sort !== DEFAULT_SORT[address.tab]) params.set(SORT, address.sort);
  if (address.kind !== null) params.set(KIND, address.kind);
  if (address.source !== null) params.set(SOURCE, address.source);
  if (address.ideaId !== null) params.set(IDEA_PARAM, address.ideaId);
  if (address.capture) params.set(NEW, NEW_IDEA);
  if (address.review) params.set(REVIEW, REVIEWING);
  if (address.convert && address.ideaId !== null) params.set(CONVERT, CONVERT_TO_WORK);
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
};

/** Another tab: its own default order, the filters kept where it has them, nothing open. */
export const onTab = (address: IdeasAddress, tab: IdeaTab): IdeasAddress => ({
  ...address,
  tab,
  sort: DEFAULT_SORT[tab],
  ...(isListTab(tab) ? {} : { kind: null, source: null }),
  ideaId: null,
  capture: false,
  review: false,
  convert: false,
});

/** Whether a filter narrows the list: its empty state is then "no ideas with these filters", with Clear. */
export const isFiltered = (address: IdeasAddress): boolean =>
  address.kind !== null || address.source !== null;

// ── Groups

export type IdeaGroupId = 'new' | 'evaluating' | 'do' | 'later' | 'no';

export interface IdeaGroup {
  readonly id: IdeaGroupId;
  readonly ideas: readonly Idea[];
}

const GROUPS: Readonly<Record<IdeaListTab, readonly IdeaGroupId[]>> = {
  awaiting: ['new', 'evaluating'],
  decided: ['do', 'later', 'no'],
};

/** The group an idea stands in: its status while it awaits, its decision once decided; a merged idea is in none. */
const groupOf = (idea: Pick<Idea, 'state'>): IdeaGroupId | null => {
  const { state } = idea;
  if (state.status === 'merged') return null;
  return state.status === 'decided' ? state.decision.value : state.status;
};

/** A tab's groups, each in the server's order, the empty ones left out. */
export const groupsOf = (tab: IdeaListTab, ideas: readonly Idea[]): readonly IdeaGroup[] =>
  GROUPS[tab]
    .map((id) => ({ id, ideas: ideas.filter((idea) => groupOf(idea) === id) }))
    .filter((group) => group.ideas.length > 0);

/** The rows as they are drawn, top to bottom: what J and K walk and where the focus goes next. */
export const rowOrder = (groups: readonly IdeaGroup[]): readonly string[] =>
  groups.flatMap((group) => group.ideas.map((idea) => idea.id));

/** The row a step from `id` lands on, or `null` past either end or when `id` is not drawn. */
export const stepFrom = (order: readonly string[], id: string, by: 1 | -1): string | null => {
  const at = order.indexOf(id);
  return at < 0 ? null : (order[at + by] ?? null);
};

/** The row the focus goes to when `id` leaves the list (decided): the next, else the one before, else none (spec §6). */
export const neighbourOf = (order: readonly string[], id: string): string | null =>
  stepFrom(order, id, 1) ?? stepFrom(order, id, -1);

// ── The trace (İz)

export const TRACE_STEPS = [
  'new',
  'evaluating',
  'decided',
  'planned',
  'progress',
  'shipped',
] as const;
type TraceMark = 'passed' | 'current' | 'future';
/** What colours the current step: a Sonra amber, a Hayır red, a shipped idea green, anything else the ink. */
type TraceTone = 'plain' | 'later' | 'no' | 'shipped';

export interface Trace {
  readonly stage: IdeaStage;
  /** The step the idea stands on, by its place in `TRACE_STEPS`. */
  readonly at: number;
  readonly marks: readonly TraceMark[];
  readonly tone: TraceTone;
}

const AT: Readonly<Record<IdeaStage, number>> = {
  new: 0,
  evaluating: 1,
  decided: 2,
  stopped: 2,
  merged: 1,
  planned: 3,
  progress: 4,
  shipped: 5,
};

/** An idea's trace: where it stands among the six steps, and the colour its decision gives the step it stands on. */
export const traceOf = (idea: Pick<Idea, 'state' | 'works' | 'milestones'>): Trace => {
  const stage = ideaStage(idea, idea.works, idea.milestones);
  const at = AT[stage];
  const decision = idea.state.status === 'decided' ? idea.state.decision.value : null;
  const tone: TraceTone =
    stage === 'shipped'
      ? 'shipped'
      : decision === 'later'
        ? 'later'
        : decision === 'no'
          ? 'no'
          : 'plain';
  return {
    stage,
    at,
    marks: TRACE_STEPS.map((_, index) =>
      index < at ? 'passed' : index === at ? 'current' : 'future',
    ),
    tone,
  };
};

/** Came back from Sonra and awaits again: the row and the panel mark it. */
export const isReturned = (idea: Pick<Idea, 'state' | 'returnedAt'>): boolean =>
  idea.returnedAt !== null && (idea.state.status === 'new' || idea.state.status === 'evaluating');

/** The decision an idea carries, or `null` while it awaits. */
export const decisionOf = (idea: Pick<Idea, 'state'>): IdeaDecision | null =>
  idea.state.status === 'decided' ? idea.state.decision : null;

/** The decision the client saw, which a decision names as `basedOn`: the guard against deciding over another's. */
export const basedOnOf = (idea: Pick<Idea, 'state'>): string | null =>
  decisionOf(idea)?.eventId ?? null;

/** A reason's first line, as a Kararlar row shows it. */
export const firstLine = (text: string): string => text.split(/\r?\n/, 1)[0]?.trim() ?? '';

// ── The score

export const SCORE_AXES = ['impact', 'effort', 'confidence'] as const;
export type ScoreAxis = (typeof SCORE_AXES)[number];
export const SCORE_LEVELS: readonly IdeaLevel[] = [1, 2, 3];

/** What has been chosen of a score: all of it, or the steps picked so far of one not yet sent. */
export type ScoreDraft = Readonly<Partial<Record<ScoreAxis, IdeaLevel>>>;

export const draftOf = (idea: Pick<Idea, 'score'>): ScoreDraft =>
  idea.score === null
    ? {}
    : { impact: idea.score.impact, effort: idea.score.effort, confidence: idea.score.confidence };

/** A digit's step (D-452): `1`–`3` Impact, `4`–`6` Effort, `7`–`9` Confidence; anything else names none. */
export const stepOfDigit = (
  key: string,
): { readonly axis: ScoreAxis; readonly level: IdeaLevel } | null => {
  if (!/^[1-9]$/.test(key)) return null;
  const digit = Number(key) - 1;
  const axis = SCORE_AXES[Math.floor(digit / 3)];
  const level = SCORE_LEVELS[digit % 3];
  return axis === undefined || level === undefined ? null : { axis, level };
};

/** The draft with one step chosen. */
export const withStep = (draft: ScoreDraft, axis: ScoreAxis, level: IdeaLevel): ScoreDraft => ({
  ...draft,
  [axis]: level,
});

/** The request a draft becomes once all three are chosen; the server takes them together or not at all. */
export const completeScore = (draft: ScoreDraft): ScoreIdeaRequest | null => {
  const { impact, effort, confidence } = draft;
  return impact === undefined || effort === undefined || confidence === undefined
    ? null
    : { impact, effort, confidence };
};

/** An idea's score, Impact x Confidence / Effort, or `null` when it has none. */
export const scoreValueOf = (idea: Pick<Idea, 'score'>): number | null =>
  idea.score === null
    ? null
    : ideaScore(idea.score.impact, idea.score.effort, idea.score.confidence);

// ── Capture

export interface CaptureDraft {
  readonly kind: IdeaKind;
  readonly title: string;
  readonly note: string;
  readonly severity: IdeaSeverity | null;
  readonly environment: string;
  /** The steps as typed, one a line. */
  readonly steps: string;
}

export const EMPTY_DRAFT: CaptureDraft = {
  kind: 'idea',
  title: '',
  note: '',
  severity: null,
  environment: '',
  steps: '',
};

/** Nothing typed and nothing chosen beyond the kind: there is no draft to bring back. */
export const isEmptyDraft = (draft: CaptureDraft): boolean =>
  draft.title.trim() === '' &&
  draft.note.trim() === '' &&
  draft.severity === null &&
  draft.environment.trim() === '' &&
  draft.steps.trim() === '';

/** A title is counted in characters, as the table's `char_length` counts it, not in UTF-16 units. */
const titleLength = (title: string): number => characters(title.trim());

/** Why a title cannot be saved, or `null` when it can. */
export const titleProblem = (title: string): 'missing' | 'long' | null => {
  const length = titleLength(title);
  if (length === 0) return 'missing';
  return length > IDEA_TITLE_MAX ? 'long' : null;
};

const filled = (text: string): string | undefined => {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed;
};

/** A bug's steps: the lines typed, empty ones left out. */
const stepsOf = (text: string): readonly string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Why a bug's steps cannot be saved (more lines than a bug holds, a line too long), or `null` when they can. */
export const stepsProblem = (text: string): 'many' | 'long' | null => {
  const steps = stepsOf(text);
  if (steps.length > IDEA_STEPS_MAX) return 'many';
  return steps.some((step) => characters(step) > IDEA_STEP_MAX) ? 'long' : null;
};

/** Why a draft cannot be sent as it is: the first field the server would refuse, never cut short on the way. */
export const draftProblem = (
  draft: CaptureDraft,
): 'title' | 'note' | 'environment' | 'steps' | null => {
  if (titleProblem(draft.title) !== null) return 'title';
  if (characters(draft.note.trim()) > IDEA_NOTE_MAX) return 'note';
  if (draft.kind === 'idea') return null;
  if (characters(draft.environment.trim()) > IDEA_ENVIRONMENT_MAX) return 'environment';
  return stepsProblem(draft.steps) === null ? null : 'steps';
};

/** An idea as the capture dialog edits it (Düzenle): its fields as they would have been typed. */
export const captureDraftOf = (idea: Idea): CaptureDraft => ({
  kind: idea.detail.kind,
  title: idea.title,
  note: idea.note ?? '',
  severity: idea.detail.kind === 'bug' ? idea.detail.severity : null,
  environment: idea.detail.kind === 'bug' ? (idea.detail.environment ?? '') : '',
  steps: idea.detail.kind === 'bug' ? (idea.detail.steps ?? []).join('\n') : '',
});

/**
 * The change an edited draft is, over the idea it edits; `null` while a field of it cannot be saved. The detail is sent whole
 * (`detail` given is all of it), so a bug's expected and actual outcome, which the dialog does not draw, are sent as they were.
 */
export const updateRequest = (draft: CaptureDraft, idea: Idea): UpdateIdeaRequest | null => {
  const request = captureRequest(draft, idea.id, 'web');
  if (request === null) return null;
  const kept = idea.detail.kind === 'bug' ? idea.detail : null;
  return {
    title: request.title,
    note: request.note ?? null,
    detail:
      request.detail.kind === 'bug'
        ? {
            ...request.detail,
            ...(kept?.expected == null ? {} : { expected: kept.expected }),
            ...(kept?.actual == null ? {} : { actual: kept.actual }),
          }
        : { kind: 'idea' },
  };
};

/** The request a draft becomes, by the client's own id; `null` while a field of it cannot be saved. */
export const captureRequest = (
  draft: CaptureDraft,
  id: string,
  source: 'web' | 'phone',
): CaptureIdeaRequest | null => {
  if (draftProblem(draft) !== null) return null;
  const note = filled(draft.note);
  const environment = filled(draft.environment);
  const steps = stepsOf(draft.steps);
  return {
    id,
    title: draft.title.trim(),
    source,
    ...(note === undefined ? {} : { note }),
    detail:
      draft.kind === 'idea'
        ? { kind: 'idea' }
        : {
            kind: 'bug',
            ...(draft.severity === null ? {} : { severity: draft.severity }),
            ...(environment === undefined ? {} : { environment }),
            ...(steps.length === 0 ? {} : { steps: [...steps] }),
          },
  };
};
