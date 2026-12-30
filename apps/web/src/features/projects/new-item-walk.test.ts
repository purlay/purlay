/**
 * New item in random orders (#2483, D-520), where `new-item-making.test.ts` names them one by one: several presses on their way at
 * once, answers that come or are lost in any order, refusals, items binned or moved by somebody else, and a window that is typed
 * in, emptied, cleared, closed and opened in another project or from a template meanwhile. Then Create is pressed until New item
 * opens empty. Whatever the order: one making gives one item, no title asked for is lost, and none is asked for with a choice the
 * person did not see beside it.
 */
import { expect, test } from 'bun:test';
import type { WorkItem, WorkItemPriority } from '@purlay/types';
import { template } from './testing/item-templates-server';
import { OTHER_PROJECT_ID, PROJECT_ID, item, recordOf } from './testing/project-world';
import { openingOf, type Draft } from './new-item-draft';
import {
  cleared,
  closed,
  made,
  madeEarlier,
  pressed,
  refused,
  renamed,
  type AsPressed,
  type SentItem,
} from './new-item-making';

const WALKS = 4000;
/** Its title stands in the window again after each item made from it, so any number may be asked for. */
const TEMPLATE_TITLE = 'Sürüm çıkar';
const TEMPLATE = template(1, 'Sürüm', [{ title: TEMPLATE_TITLE, body: 'Adımlar' }]);

/** The same numbers for the same seed, so a walk that falls is walked again (mulberry32). */
const numbersOf = (seed: number): ((below: number) => number) => {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
};

type Outcome = WorkItem | 'taken' | 'forbidden';

/** One request, from the press to its answer. */
interface Way {
  id: string;
  readonly asked: AsPressed;
  readonly window: number;
  readonly another: boolean;
  /** What the server did, once it has the request. */
  outcome: Outcome | null;
  /** The item another press of it was told of. */
  known: WorkItem | null;
}

class Walk {
  readonly steps: string[] = [];
  readonly wrong: string[] = [];
  private held: Draft | undefined;
  private isOpen = false;
  private window = 0;
  private lastNumber = 0;
  private ways: Way[] = [];
  private readonly items = new Map<string, WorkItem>();
  private readonly trash = new Set<string>();
  private readonly timesTyped = new Map<string, number>();
  private readonly asked = new Set<string>();
  private readonly letGo = new Set<string>();
  /** The priority last seen beside each title. */
  private readonly seen = new Map<string, WorkItemPriority>();

  private readonly number: (below: number) => number;

  constructor(seed: number) {
    this.number = numbersOf(seed);
  }

  private next(prefix: string): string {
    this.lastNumber += 1;
    return `${prefix}${String(this.lastNumber)}`;
  }
  private oneOf<T>(all: readonly T[]): T | undefined {
    return all[this.number(all.length)];
  }
  private now(): Draft {
    if (this.held === undefined) throw new Error('no window');
    return this.held;
  }
  /** What the rules put in the window; a title that comes back brings what was seen beside it. */
  private change(by: (held: Draft) => Draft): void {
    if (this.held === undefined) return;
    const before = this.held;
    const after = by(before);
    this.held = this.isOpen ? after : (closed(after) ?? undefined);
    this.looks(before.title);
  }
  private looks(before: string): void {
    const { held } = this;
    if (held === undefined || held.title === before || !this.asked.has(held.title)) return;
    // Of two items of the same title there is no telling which it is.
    if (this.timesTyped.get(held.title) !== 1) return;
    if (this.seen.get(held.title) !== held.priority)
      this.wrong.push(`${held.title} came back ${held.priority}`);
  }
  private typed(title: string): void {
    this.lets();
    this.timesTyped.set(title, (this.timesTyped.get(title) ?? 0) + 1);
    this.held = { ...this.now(), title };
    this.seen.set(title, this.now().priority);
  }
  /** The title in sight is the person's to let go. */
  private lets(): void {
    this.letGo.add(this.now().title);
  }
  private opens(projectId: string): void {
    const before = this.held?.title ?? '';
    this.held = openingOf(this.held, { projectId, typeId: undefined, assigneeId: undefined });
    this.isOpen = true;
    this.window += 1;
    this.looks(before);
    this.steps.push(`open ${projectId === PROJECT_ID ? 'here' : 'elsewhere'}: ${this.now().title}`);
  }
  private closes(): void {
    const before = this.now().title;
    this.held = closed(this.now()) ?? undefined;
    this.isOpen = false;
    this.looks(before);
    this.steps.push('close');
  }
  private presses(another: boolean): void {
    const before = this.now();
    const last: SentItem = { ...before, parentId: null };
    const { held, making } = pressed(before, last, this.next('id-'));
    this.held = held;
    this.asked.add(before.title);
    this.seen.set(before.title, before.priority);
    this.ways.push({
      id: making.id,
      asked: making,
      window: this.window,
      another,
      outcome: null,
      known: null,
    });
    this.steps.push(`create ${before.title}, ${before.priority}`);
  }
  private serves(way: Way, forbids: boolean): void {
    way.outcome = this.outcomeOf(way, forbids);
    this.steps.push(`the server has ${way.id}${forbids ? ' and refuses' : ''}`);
  }
  private outcomeOf({ id, asked }: Way, forbids: boolean): Outcome {
    if (forbids) return 'forbidden';
    if (this.trash.has(id)) return 'taken';
    const there = this.items.get(id);
    if (there !== undefined) return there;
    const { title, body, priority, projectId, typeId, statusId } = asked.sent.at(-1) ?? this.now();
    const whole = { title, body, priority, projectId, typeId, statusId };
    const fresh = {
      ...recordOf(item(60)),
      ...whole,
      parentId: null,
      assigneeId: null,
      dueOn: null,
    };
    this.items.set(id, fresh);
    return fresh;
  }
  /** As `window-make.ts` takes an answer. */
  private answers(way: Way, isLost: boolean): void {
    this.steps.push(`${way.id} ${isLost ? 'is lost' : 'is answered'}`);
    if (!isLost && way.outcome === 'taken' && way.known === null) {
      const [taken, free] = [way.id, this.next('id-')];
      this.change((held) => renamed(held, taken, free));
      for (const each of this.ways) if (each.id === taken) each.id = free;
      way.outcome = null;
      return;
    }
    this.ways = this.ways.filter((each) => each !== way);
    const told = !isLost && typeof way.outcome === 'object' ? way.outcome : null;
    const there = told ?? way.known;
    if (there === null) {
      this.change((held) => refused(held, way.id));
      return;
    }
    for (const each of this.ways) if (each.id === way.id) each.known = there;
    const free = this.next('id-');
    this.change((held) => made(held, way.id, there, free));
    const isHere = this.isOpen && way.window === this.window;
    if (isHere && (!way.another || madeEarlier(there, way.asked) !== null)) this.closes();
  }

  private elsewhere(): void {
    const way = this.oneOf(this.ways);
    const id = this.oneOf([...this.items.keys()]);
    switch (this.number(4)) {
      case 0:
      case 1:
        if (way?.outcome === null) this.serves(way, this.number(6) === 0);
        return;
      case 2:
        if (way !== undefined) this.answers(way, way.outcome === null || this.number(3) === 0);
        return;
      default:
        if (id === undefined) return;
        this.steps.push(`${id} is binned`);
        this.trash.add(id);
    }
  }
  private person(): void {
    if (!this.isOpen) {
      this.opens(this.number(3) === 0 ? OTHER_PROJECT_ID : PROJECT_ID);
      return;
    }
    const isBusy = this.ways.some((way) => way.window === this.window);
    const { title } = this.now();
    const doings: readonly (() => void)[] = [
      (): void => {
        this.typed(this.next('T'));
        this.steps.push(`type ${this.now().title}`);
      },
      (): void => {
        const again = this.oneOf([...this.asked]);
        if (again === undefined || again === title) return;
        this.typed(again);
        this.steps.push(`type ${again} again`);
      },
      (): void => {
        if (!isBusy && title !== '') this.presses(this.number(2) === 0);
      },
      (): void => {
        if (!isBusy && title !== '') this.presses(this.number(2) === 0);
      },
      (): void => {
        this.lets();
        this.held = this.number(2) === 0 ? { ...this.now(), title: '' } : cleared(this.now());
        this.steps.push('empty or clear');
      },
      (): void => {
        const priority = this.oneOf(['none', 'low', 'high'] as const) ?? 'none';
        this.held = { ...this.now(), priority };
        this.seen.set(title, priority);
        this.steps.push(priority);
      },
      (): void => {
        const isHere = this.now().projectId === PROJECT_ID;
        this.held = {
          ...this.now(),
          projectId: isHere ? OTHER_PROJECT_ID : PROJECT_ID,
          template: isHere || title === '' ? null : TEMPLATE,
        };
        this.steps.push('another project');
      },
      (): void => {
        this.closes();
      },
    ];
    this.oneOf(doings)?.();
  }
  private settles(): void {
    for (let way = this.ways[0]; way !== undefined; way = this.ways[0])
      if (way.outcome === null) this.serves(way, false);
      else this.answers(way, false);
  }
  /** Everything that was wrong with it. */
  walked(): readonly string[] {
    for (let left = 6 + this.number(30); left > 0; left -= 1)
      if (this.number(2) === 0) this.person();
      else this.elsewhere();
    this.settles();
    if (this.isOpen) this.closes();
    this.steps.push('until it opens empty:');
    for (let opening = 0; this.held !== undefined; opening += 1) {
      if (opening > 30) return [...this.wrong, 'never opens empty'];
      this.opens(PROJECT_ID);
      if (this.now().title !== '') this.presses(false);
      this.settles();
      if (this.isOpen) this.held = undefined;
    }
    const live = [...this.items]
      .filter(([id]) => !this.trash.has(id))
      .map(([, { title }]) => title);
    const ever = new Set([...this.items.values()].map(({ title }) => title));
    return [
      ...this.wrong,
      ...[...new Set(live)]
        .filter(
          (title) =>
            title !== TEMPLATE_TITLE &&
            live.filter((each) => each === title).length > (this.timesTyped.get(title) ?? 0),
        )
        .map((title) => `${title} is made twice`),
      ...[...this.asked]
        .filter((title) => !ever.has(title) && !this.letGo.has(title))
        .map((title) => `${title} is lost`),
    ];
  }
}

test('one making gives one item, no title is lost and no choice changes unseen, in any order', () => {
  const fallen: {
    readonly seed: number;
    readonly wrong: readonly string[];
    readonly steps: readonly string[];
  }[] = [];
  for (let seed = 1; seed <= WALKS; seed += 1) {
    const walk = new Walk(seed);
    const wrong = walk.walked();
    if (wrong.length > 0) fallen.push({ seed, wrong, steps: walk.steps });
  }
  // The shortest of them is the one to read.
  expect(fallen.toSorted((a, b) => a.steps.length - b.steps.length)[0]).toBeUndefined();
});
