/**
 * Ideas as Fikirler's tests build them (D-450): a plain new idea by default, every field a test does not name fixed, so a test
 * says only what it is about.
 */
import type { Idea, IdeaDecision, ReferencedItem } from '@purlay/types';

let next = 1;

/** An id of the server's shape, different for every idea a run makes. */
const ideaId = (): string => `0190a000-0000-7000-8000-${String(next++).padStart(12, '0')}`;

export const anIdea = (over: Partial<Idea> = {}): Idea => {
  const number = over.number ?? next;
  return {
    id: ideaId(),
    number,
    title: `Fikir ${String(number)}`,
    note: null,
    detail: { kind: 'idea' },
    origin: { source: 'web' },
    state: { status: 'new' },
    score: null,
    authorId: null,
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:00:00.000Z',
    returnedAt: null,
    voteCount: 0,
    noteCount: 0,
    voted: false,
    following: false,
    works: [],
    milestones: [],
    release: null,
    ...over,
  };
};

/** A decision as the server stores one, by nobody in particular, on the 19th. */
export const aDecision = (
  value: IdeaDecision['value'],
  reason: string | null = value === 'do' ? null : 'Şimdilik değil',
): IdeaDecision => {
  const decided = {
    eventId: ideaId(),
    decidedBy: null,
    decidedAt: '2026-12-19T10:00:00.000Z',
  };
  if (value === 'do') return { value, reason, ...decided };
  if (value === 'later')
    return { value, reason: reason ?? 'Sonra', revisitOn: '2027-01-19', ...decided };
  return { value, reason: reason ?? 'Hayır', ...decided };
};

/** The work an idea became, as the reference resolve answers it for this reader: KDK-13, in progress. */
export const aReferencedWork = (over: Partial<ReferencedItem> = {}): ReferencedItem => ({
  id: '0190a000-0000-7000-8000-00000000a013',
  key: 'KDK-13',
  title: 'Şube açılışı',
  state: 'open',
  statusName: 'Sürüyor',
  statusTone: 'blue',
  statusGlyph: 'half',
  assigneeId: null,
  dueOn: null,
  projectId: '0190a000-0000-7000-8000-00000000a001',
  projectName: 'Kadıköy şubesi',
  archived: false,
  ...over,
});

/** The resolve of the given items: the ids it does not hold are left out, as the server leaves out what the reader may not see. */
export const resolving =
  (...items: readonly ReferencedItem[]) =>
  (_workspaceId: string, ids: readonly string[]): Promise<ReferencedItem[]> =>
    Promise.resolve(items.filter((item) => ids.includes(item.id)));

/** An idea decided `value`. */
export const aDecidedIdea = (value: IdeaDecision['value'], over: Partial<Idea> = {}): Idea =>
  anIdea({ state: { status: 'decided', decision: aDecision(value) }, ...over });
