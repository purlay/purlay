/** The numbers `budget:browser` judges (`budget-browser.ts`): what each is called, the file and the place it is read from, and its shard. */

/**
 * The measuring files run on up to three runners a project (#1713): one pass of them all took 10 to 11.6 minutes, and a
 * regression measured again made it twice that against a 20-minute job. The second shard is the projects' 5 000-item
 * world's List, saved views and Board (`projects-performance.e2e.ts`), the third its Timeline, Calendar, full Board column,
 * New item split and List with Labels shown (`projects-performance-plan.e2e.ts`: the world's one file was the longest leg,
 * so it is two) and its List of two levels (`projects-performance-groups.e2e.ts`); the first is every other file that writes
 * a measurement. The split is by file, not by Playwright's `--shard`, which counts tests: adding one must not move a
 * measurement to another runner unseen.
 * `apps/web/playwright.config.ts` holds the same three sets of files (`MEASURING_SHARDS`), and a test lists both.
 */
export type Shard = 1 | 2 | 3;
export const SHARDS: readonly Shard[] = [1, 2, 3];

/**
 * The shard a measure's file belongs to. A name is checked against the third shard's views first: `projects-board-column-`
 * also begins `projects-board-`, and `projects-list-labels-` and `projects-list-two-levels-` `projects-list-`, which are the
 * second's.
 */
const shardOf = (file: string): Shard => {
  if (/^projects-(timeline|calendar|board-column|buttons|list-labels|list-two-levels)-/.test(file))
    return 3;
  return file.startsWith('projects-') ? 2 : 1;
};

/**
 * Each number: its name in the report, the file it is in, and where in that file. The middle of
 * each run, not its tail: a p95 of twenty is the second-worst of twenty, one stall on a shared
 * machine moves it by half, and a gate that fails on one stall is re-run until nobody reads it
 * (D-49). A real slowdown moves the median. The tests still hold the p95s to their lines.
 */
/**
 * A scroll or a zoom is judged by the mean of its frame times, not by their median (#1770). The median of a run of
 * frames sits on the display's refresh steps (16.7, 33.3, 50 ms), so a runner a few frames slower moved it a whole step
 * and failed a gate whose limit is a ratio of the last step; the mean over the same fixed, time-driven interaction is
 * continuous (it is the interval over the frame count), so it moves with the slowdown and not with the step. The
 * median is still printed, for context, and never judged.
 */
const frameTimes = (
  name: string,
  file: string,
  at: readonly string[],
): readonly { name: string; file: string; at: readonly string[]; context?: true }[] => [
  { name: `${name}, frame mean`, file, at: [...at, 'frames', 'mean'] },
  { name: `${name}, frame median`, file, at: [...at, 'frames', 'p50'], context: true },
];

export const MEASURES = [
  {
    name: 'cold load, median of five',
    file: 'cold-load',
    at: ['elapsed'],
    waitsForServer:
      'performance.e2e.ts cold load to an interactive channel with a warm cache is under a second and a half',
  },
  {
    name: 'keystroke to the document, median',
    file: 'keystroke-to-paint',
    at: ['toDocument', 'p50'],
  },
  {
    name: 'keystroke to the next frame, median',
    file: 'keystroke-to-paint',
    at: ['toNextFrame', 'p50'],
  },
  { name: 'channel switch, median', file: 'channel-switch', at: ['p50'] },
  {
    name: 'channel switch back after 2000 messages were read, median',
    file: 'feed-scale',
    at: ['loaded-2000', 'switchBack', 'p50'],
  },
  // The projects' 5 000-item project (`projects-performance.e2e.ts`, D-369): the middle of each run at 4× CPU, and the
  // first openings at 1×, which happen once a page and have no middle.
  ...frameTimes('projects List scroll at 4× CPU', 'projects-list-cpu4', ['scroll']),
  // The same List grouped by status, every group open, flung as the plan was (D-445).
  ...frameTimes('projects List scroll grouped at 4× CPU', 'projects-list-cpu4', ['groupedScroll']),
  // Every column shown at its widest, scrolled sideways with Item pinned, at 1× (D-433).
  ...frameTimes('projects List sideways scroll at 1× CPU', 'projects-list-cpu1', ['sideways']),
  // On that List, a column's grip carried narrower and back at 1× (D-440).
  ...frameTimes('projects List column resize at 1× CPU', 'projects-list-cpu1', ['resize']),
  {
    name: 'projects branch at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['branch', 'toFrame', 'p50'],
  },
  {
    name: 'projects status change at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['status', 'toFrame', 'p50'],
  },
  // The keyboard's step at 4× CPU (D-446): ↓ among the rows, and → and ↓ among an item's cells.
  {
    name: 'projects row step at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['rowStep', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell step at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['cellStep', 'toFrame', 'p50'],
  },
  // A cell edited in place at 4× CPU (D-448): its editor opened, to the frame; its save, in the document before the server.
  {
    name: 'projects cell editor at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell saved at 4× CPU, to the document, median',
    file: 'projects-list-cpu4',
    at: ['cellSaved', 'toDocument', 'p50'],
  },
  // A cell's menu at 4× CPU (D-448, plan PR 9a): opened by Enter, to the frame; a choice in it, painted before the server.
  {
    name: 'projects cell menu at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['menuOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell choice at 4× CPU, to the document, median',
    file: 'projects-list-cpu4',
    at: ['choicePainted', 'toDocument', 'p50'],
  },
  // A same-field conflict's dialog at 4× CPU (D-448, plan PR 9b): from the item's answer read after the refusal, to its frame.
  {
    name: 'projects cell conflict dialog at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['conflictOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects sort of three keys at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['sort', 'toFrame', 'p50'],
  },
  {
    name: 'projects grouping change at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['grouping', 'toFrame', 'p50'],
  },
  {
    name: 'projects group fold at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['fold', 'toFrame', 'p50'],
  },
  {
    name: 'projects panel at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['panel', 'toFrame', 'p50'],
  },
  // The List with Labels shown, every item wearing three of a hundred (D-439, plan PR 12), at 4× CPU.
  ...frameTimes('projects List scroll with Labels at 4× CPU', 'projects-list-labels-cpu4', [
    'scroll',
  ]),
  {
    name: 'projects labels editor at 4× CPU, to the frame, median',
    file: 'projects-list-labels-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects grouping by label at 4× CPU, to the frame, median',
    file: 'projects-list-labels-cpu4',
    at: ['byLabel', 'toFrame', 'p50'],
  },
  // The List grouped by status and, in each group, by person (D-542), at 4× CPU.
  ...frameTimes('projects List scroll of two levels at 4× CPU', 'projects-list-two-levels-cpu4', [
    'scroll',
  ]),
  {
    name: 'projects grouping of two levels at 4× CPU, to the frame, median',
    file: 'projects-list-two-levels-cpu4',
    at: ['grouping', 'two', 'toFrame', 'p50'],
  },
  {
    name: 'projects sub-group fold at 4× CPU, to the frame, median',
    file: 'projects-list-two-levels-cpu4',
    at: ['fold', 'subGroup', 'toFrame', 'p50'],
  },
  // The List with a project's eight fields shown, every item holding a value in each (D-457), at 4× CPU: scrolled, a select
  // field's editor opened, and a choice saved, in the document before the server.
  ...frameTimes('projects List scroll with eight fields at 4× CPU', 'projects-list-fields-cpu4', [
    'scroll',
  ]),
  {
    name: 'projects field editor at 4× CPU, to the frame, median',
    file: 'projects-list-fields-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    // "Onto": the way back to Status is not in it. Its name was "by a field" while it was, so main's older runs, which mix the
    // two, are not what it is held to (#2189).
    name: 'projects grouping onto a field at 4× CPU, to the frame, median',
    file: 'projects-list-fields-cpu4',
    at: ['fieldGrouping', 'toFrame', 'p50'],
  },
  {
    name: 'projects field saved at 4× CPU, to the document, median',
    file: 'projects-field-saved-cpu4',
    at: ['fieldSaved', 'toDocument', 'p50'],
  },
  {
    name: 'projects first panel at 1× CPU',
    file: 'projects-list-cpu1',
    at: ['panel', 'firstToFrame'],
  },
  ...frameTimes('projects Board column scroll at 4× CPU', 'projects-board-cpu4', ['columnScroll']),
  ...frameTimes('projects card drag at 4× CPU', 'projects-board-cpu4', ['drag']),
  // A Board column of over a hundred cards, every one drawn (the typical project): a card picked up and put back with Escape,
  // and carried over the next column's cards, at 4× CPU (D-369). The put back to its frame painted, not to the frame's
  // callbacks, which its restyle of the board fell before or after by the key-up's timing (#1937, D-443 as amended).
  {
    name: 'projects card picked up from a full column at 4× CPU, to the frame, median',
    file: 'projects-board-column-cpu4',
    at: ['pickup', 'toFrame', 'p50'],
  },
  {
    name: 'projects card put back with Escape on a full column at 4× CPU, to the frame painted, median',
    file: 'projects-board-column-cpu4',
    at: ['cancel', 'toPainted', 'p50'],
  },
  ...frameTimes(
    'projects card carried over a full column at 4× CPU',
    'projects-board-column-cpu4',
    ['move'],
  ),
  {
    name: 'projects cached view switch at 4× CPU, median',
    file: 'projects-board-cpu4',
    at: ['viewSwitch', 'cachedToFrame', 'p50'],
  },
  // The Timeline (D-398): its rows scrolled every branch open, and its zoom swept by Ctrl + wheel, at 4× CPU.
  ...frameTimes('projects Timeline scroll at 4× CPU', 'projects-timeline-cpu4', ['scroll']),
  ...frameTimes('projects Timeline zoom at 4× CPU', 'projects-timeline-cpu4', ['zoom']),
  // The same with 10 000 blocks links, their arrows drawn for the rows in sight and the critical path on (D-403).
  ...frameTimes('projects Timeline with links, scroll at 4× CPU', 'projects-timeline-links-cpu4', [
    'scroll',
  ]),
  ...frameTimes('projects Timeline with links, zoom at 4× CPU', 'projects-timeline-links-cpu4', [
    'zoom',
  ]),
  // The Calendar (D-406): a month of 1 000 dated items drawn from nothing and changed, and a chip dragged, at 4× CPU.
  {
    name: 'projects Calendar drawn at 4× CPU, to the frame, median',
    file: 'projects-calendar-cpu4',
    at: ['viewSwitch', 'cachedToFrame', 'p50'],
  },
  {
    name: 'projects Calendar month changed at 4× CPU, to the frame, median',
    file: 'projects-calendar-cpu4',
    at: ['monthSwitch', 'p50'],
  },
  ...frameTimes('projects Calendar chip drag at 4× CPU', 'projects-calendar-cpu4', ['drag']),
  {
    name: 'projects first Board at 1× CPU',
    file: 'projects-board-cpu1',
    at: ['viewSwitch', 'firstToFrame'],
  },
].map((measure) => ({
  ...measure,
  shard: shardOf(measure.file),
})) as readonly {
  readonly name: string;
  readonly file: string;
  readonly at: readonly string[];
  readonly shard: Shard;
  /** Printed beside the judged numbers and never judged: it can neither regress nor go missing. */
  readonly context?: true;
  /** The test of a number that has the server's time in it, by its full title: what a change to the server alone can slow. */
  readonly waitsForServer?: string;
}[];
