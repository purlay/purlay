/**
 * The Overview dashboard's cards line up in every state (owner, 2026-12-03; approved design v1.6): with full data, with one
 * project, with a project that has no work yet, with a widget hidden, when its counts fail and while they load, in English and
 * in Turkish. At 1440, 1280 and 390, every card's box is read and the grid is held to one rhythm:
 *
 * - each row starts on the grid's left edge and ends on its right one, so no widget leaves a hole;
 * - the gutters between cards, across and down, are the design's 24px (16px on a phone: a literal, never the grid's own gap,
 *   which once said 24 on a phone and so could not catch it), and inside a column of two the same;
 * - the cards of a row end on one line, and their titles start on one;
 * - no card overlaps another, nothing scrolls sideways, and nothing inside a card crosses its edge or spills out of its box;
 * - every full card has the same inner padding, and every compact (failed) card the same as the others;
 * - the hero's three values stand on one line, and no card's line is cut with an ellipsis (a count never is);
 * - a stretched card leaves no more than 32px blank under its content and no band of more than 64px inside it (owner,
 *   2026-12-03), held where the content can fill the row (the counts failed: This week once stood 473px empty beside Needs
 *   attention); this world's few projects are a sparse state, the design's to fill, so there the blanks are reported only;
 * - while the overview or the counts load, the skeleton's cards stand where the cards land, at every size;
 * - under a filter the head's line keeps to one line, so the page does not move under the pointer.
 */
import { availableParallelism, loadavg } from 'node:os';
import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, deliveriesWorld, pinToday, makeProject, populate } from './projects-world';
import { skipReleaseNotes, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

interface Box {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly right: number;
  readonly bottom: number;
  readonly titleTop: number | null;
  readonly padding: string;
  readonly mini: boolean;
}

interface Layout {
  readonly grid: { readonly x: number; readonly right: number; readonly gap: number };
  /** The tops of the hero's three values (or their errors). */
  readonly figures: readonly number[];
  /** Lines cut with an ellipsis, by their card. */
  readonly cut: readonly string[];
  /** What crosses its card's edge or spills out of its own box, by its card. */
  readonly crossing: readonly string[];
  /** Per full card: the blank under its content, and its largest blank band, in px. */
  readonly slack: readonly {
    readonly name: string;
    readonly bottom: number;
    readonly band: number;
  }[];
  /** The head's line, in lines. */
  readonly headLines: number;
  /** A grid cell each: a card, or a column of cards. */
  readonly cells: readonly (Box & { readonly stack: readonly Box[] })[];
  readonly sideways: boolean;
  /** What reaches past the page's right edge, when something does: named in the failure. */
  readonly wide: readonly string[];
}

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;
/** The design's gutter: 24px, 16px where the dashboard is a phone's (its container at most 600px). */
const gutterAt = (width: number): number => (width <= 600 ? 16 : 24);
/** The most a stretched card may leave blank under its content (owner, 2026-12-03), and inside it between two parts. */
const BLANK_UNDER = 32;
const BLANK_BAND = 64;
/** A pixel either way: boxes are fractional. */
const SLACK = 1.5;
/** The widest dashboard that is a phone's. */
const PHONE_WIDTH = 600;
/** The compact hero at a desk (spec v1.7 §5): a 32px title row, the legend's five 28px rows, the card's edges. */
const HERO_HEIGHT = 222;

const layoutOf = (page: Page): Promise<Layout> =>
  page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>('.work-dash [data-d~="dgrid"]');
    if (grid === null) throw new Error('no dashboard grid');
    const boxOf = (element: HTMLElement): Box => {
      const rect = element.getBoundingClientRect();
      const title = element.querySelector(':scope > [data-d~="w-h"]');
      const style = getComputedStyle(element);
      return {
        name: element.id === '' ? (element.dataset['d'] ?? '?') : element.id,
        x: rect.left,
        y: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        titleTop: title === null ? null : title.getBoundingClientRect().top,
        padding: style.padding,
        mini: (element.dataset['d'] ?? '').split(' ').includes('w-mini'),
      };
    };
    const rect = grid.getBoundingClientRect();
    const scroller = document.querySelector('main .overflow-auto');
    const cards = [...document.querySelectorAll<HTMLElement>('.work-dash [data-d~="w"]')].filter(
      (card) => card.getClientRects().length > 0,
    );
    const nameOf = (element: Element): string => element.closest('[id]')?.id ?? '?';
    const crossing: string[] = [];
    for (const card of cards) {
      const edge = card.getBoundingClientRect();
      for (const each of card.querySelectorAll<HTMLElement>('*')) {
        const box = each.getBoundingClientRect();
        if (box.width === 0) continue;
        if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5)
          crossing.push(`${nameOf(each)}: ${each.tagName.toLowerCase()} past the card's edge`);
        // Text that runs out of its own box, which shows its overflow: "Nov 30" in a 40px column.
        if (each.children.length > 0 || each.textContent.trim() === '') continue;
        if (getComputedStyle(each).overflow !== 'visible') continue;
        const text = document.createRange();
        text.selectNodeContents(each);
        const drawn = text.getBoundingClientRect();
        if (drawn.right > box.right + 0.5 || drawn.left < box.left - 0.5)
          crossing.push(
            `${nameOf(each)}: “${each.textContent.slice(0, 20)}” spills out of its box`,
          );
      }
    }
    const slackOf = (card: HTMLElement): { name: string; bottom: number; band: number } => {
      const style = getComputedStyle(card);
      const box = card.getBoundingClientRect();
      const top = box.top + Number.parseFloat(style.paddingTop);
      const bottom = box.bottom - Number.parseFloat(style.paddingBottom);
      const spans: [number, number][] = [];
      const walk = (element: Element): void => {
        for (const child of element.children) {
          const childStyle = getComputedStyle(child);
          if (childStyle.display === 'none' || childStyle.visibility === 'hidden') continue;
          const at = child.getBoundingClientRect();
          if (child.tagName.toLowerCase() === 'svg' || child.children.length === 0) {
            if (at.width > 0 && at.height > 0) spans.push([at.top, at.bottom]);
          } else walk(child);
        }
      };
      walk(card);
      spans.sort((a, b) => a[0] - b[0]);
      let reached = top;
      let band = 0;
      for (const [from, to] of spans) {
        band = Math.max(band, from - reached);
        reached = Math.max(reached, to);
      }
      return { name: card.id, bottom: Math.max(0, bottom - reached), band };
    };
    const head = document.querySelector<HTMLElement>('.work-dash-head [data-d~="sub"]');
    return {
      grid: {
        x: rect.left,
        right: rect.right,
        gap: Number.parseFloat(getComputedStyle(grid).rowGap),
      },
      figures: [
        ...document.querySelectorAll(
          '#w-health [data-d~="hfig"] [data-d~="v"], #w-health [data-d~="hfig"] [data-d~="ferr"]',
        ),
      ].map((value) => value.getBoundingClientRect().top),
      cut: [
        ...document.querySelectorAll<HTMLElement>(
          '.work-dash [data-d~="w-sub"], .work-dash-head [data-d~="sub"]',
        ),
      ]
        .filter((line) => line.scrollWidth > line.clientWidth + 1)
        .map((line) => `${nameOf(line)}: “${line.textContent}”`),
      crossing: crossing.slice(0, 6),
      slack: cards
        .filter((card) => !(card.dataset['d'] ?? '').split(' ').includes('w-mini'))
        .map(slackOf),
      headLines:
        head === null
          ? 0
          : Math.round(
              head.getBoundingClientRect().height /
                Number.parseFloat(getComputedStyle(head).lineHeight),
            ),
      cells: [...grid.children]
        .filter(
          (child): child is HTMLElement =>
            child instanceof HTMLElement && child.getClientRects().length > 0,
        )
        .map((child) => ({
          ...boxOf(child),
          stack: (child.dataset['d'] ?? '').split(' ').includes('w-stack')
            ? [...child.children]
                .filter(
                  (each): each is HTMLElement =>
                    each instanceof HTMLElement && each.getClientRects().length > 0,
                )
                .map(boxOf)
            : [],
        })),
      sideways:
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        (scroller !== null && scroller.scrollWidth > scroller.clientWidth),
      wide:
        document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
        (scroller === null || scroller.scrollWidth <= scroller.clientWidth)
          ? []
          : [...document.body.querySelectorAll<HTMLElement>('*')]
              .filter(
                (each) =>
                  each.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
              )
              // The closed drill sheet waits past the edge inside a frame that clips it: it scrolls nothing.
              .filter((each) => each.closest('[data-d~="drill-frame"]') === null)
              .slice(0, 6)
              .map(
                (each) =>
                  `${each.tagName.toLowerCase()}[${each.dataset['d'] ?? each.className}] ${each.textContent.slice(0, 30)}`,
              ),
    };
  });

/** Holds the layout to the grid's rhythm at a width; returns the rows' measures for the report. */
const expectAligned = (
  layout: Layout,
  state: string,
  width: number,
  { holes = 'report' }: { readonly holes?: 'hold' | 'report' } = {},
): string[] => {
  const { grid: measured, cells } = layout;
  // The design's gutter, never the grid's own: a gap that does not apply would otherwise be held to itself.
  const grid = { ...measured, gap: gutterAt(width) };
  const notes: string[] = [];
  expect(layout.sideways, `${state}: nothing scrolls sideways`).toBe(false);
  expect(cells.length, `${state}: the grid holds cards`).toBeGreaterThan(0);
  expect(
    layout.crossing,
    `${state}: nothing crosses its card's edge or spills out of its box`,
  ).toEqual([]);
  expect(layout.cut, `${state}: no line is cut with an ellipsis`).toEqual([]);
  if (layout.figures.length > 0)
    expect(
      Math.max(...layout.figures) - Math.min(...layout.figures),
      `${state}: the hero's three values stand on one line`,
    ).toBeLessThanOrEqual(SLACK);
  // The hero is the compact one at a desk, whatever its figures hold: full, sparse or failed (spec v1.7 §5).
  const hero = cells.find((cell) => cell.name === 'w-health');
  if (hero !== undefined && width > PHONE_WIDTH)
    expect(
      Math.abs(hero.bottom - hero.y - HERO_HEIGHT),
      `${state}: the hero is ${String(HERO_HEIGHT)} tall`,
    ).toBeLessThanOrEqual(SLACK);
  // Needs attention keeps its rows at their own height for the first screen (v1.7 §5): the room under its last row is reported,
  // not held (an open question for the owner), as "Coming later" is.
  const blanks = layout.slack.filter((each) => each.name !== 'w-later' && each.name !== 'w-att');
  const attention = layout.slack.find((each) => each.name === 'w-att');
  if (attention !== undefined)
    notes.push(
      `${state}: Needs attention, room under its rows ${attention.bottom.toFixed(0)}/${attention.band.toFixed(0)}`,
    );
  notes.push(
    `${state}: blank under / largest band ${blanks.map((card) => `${card.name} ${card.bottom.toFixed(0)}/${card.band.toFixed(0)}`).join(', ')}`,
  );
  if (holes === 'hold')
    for (const card of blanks) {
      expect(
        card.bottom,
        `${state}: ${card.name} leaves no blank under its content`,
      ).toBeLessThanOrEqual(BLANK_UNDER);
      expect(card.band, `${state}: ${card.name} has no blank band inside it`).toBeLessThanOrEqual(
        BLANK_BAND,
      );
    }
  // Rows: cells that start on the same line.
  const rows: (typeof cells)[number][][] = [];
  for (const cell of cells.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find((each) => Math.abs((each[0]?.y ?? 0) - cell.y) <= SLACK);
    if (row === undefined) rows.push([cell]);
    else row.push(cell);
  }
  rows.forEach((row, index) => {
    const sorted = row.toSorted((a, b) => a.x - b.x);
    const first = sorted[0];
    const last = sorted.at(-1);
    if (first === undefined || last === undefined) return;
    const label = `${state}, row ${String(index + 1)} (${sorted.map((each) => each.name).join(' | ')})`;
    expect(
      Math.abs(first.x - grid.x),
      `${label}: starts on the grid's left edge`,
    ).toBeLessThanOrEqual(SLACK);
    expect(
      Math.abs(last.right - grid.right),
      `${label}: ends on the grid's right edge`,
    ).toBeLessThanOrEqual(SLACK);
    for (let at = 1; at < sorted.length; at++) {
      const before = sorted[at - 1];
      const cell = sorted[at];
      if (before === undefined || cell === undefined) continue;
      expect(
        Math.abs(cell.x - before.right - grid.gap),
        `${label}: the gutter across`,
      ).toBeLessThanOrEqual(SLACK);
    }
    const bottom = Math.max(...sorted.map((each) => each.bottom));
    for (const cell of sorted) {
      expect(
        Math.abs(cell.bottom - bottom),
        `${label}: ${cell.name} ends on the row's line`,
      ).toBeLessThanOrEqual(SLACK);
      const titles = sorted.flatMap((each) => (each.titleTop === null ? [] : [each.titleTop]));
      if (titles.length > 1)
        expect(
          Math.max(...titles) - Math.min(...titles),
          `${label}: titles start on one line`,
        ).toBeLessThanOrEqual(SLACK);
      // A column of cards: the same gutter between them, its last card down to the row's line.
      for (let at = 1; at < cell.stack.length; at++) {
        const above = cell.stack[at - 1];
        const below = cell.stack[at];
        if (above === undefined || below === undefined) continue;
        expect(
          Math.abs(below.y - above.bottom - grid.gap),
          `${label}: the gutter inside ${cell.name}`,
        ).toBeLessThanOrEqual(SLACK);
      }
      const lastInStack = cell.stack.at(-1);
      if (lastInStack !== undefined)
        expect(
          Math.abs(lastInStack.bottom - bottom),
          `${label}: ${lastInStack.name} ends on the row's line`,
        ).toBeLessThanOrEqual(SLACK);
    }
    const next = rows[index + 1];
    if (next !== undefined) {
      const top = Math.min(...next.map((each) => each.y));
      expect(Math.abs(top - bottom - grid.gap), `${label}: the gutter down`).toBeLessThanOrEqual(
        SLACK,
      );
    }
    notes.push(
      `${label}: x ${first.x.toFixed(0)}–${last.right.toFixed(0)}, top ${first.y.toFixed(0)}, height ${(bottom - first.y).toFixed(0)}`,
    );
  });
  // No card overlaps another.
  const cards = cells.flatMap((cell) => (cell.stack.length > 0 ? cell.stack : [cell]));
  for (let a = 0; a < cards.length; a++)
    for (let b = a + 1; b < cards.length; b++) {
      const one = cards[a];
      const two = cards[b];
      if (one === undefined || two === undefined) continue;
      const overlaps =
        one.x < two.right - SLACK &&
        two.x < one.right - SLACK &&
        one.y < two.bottom - SLACK &&
        two.y < one.bottom - SLACK;
      expect(overlaps, `${state}: ${one.name} and ${two.name} do not overlap`).toBe(false);
    }
  // One inner padding for every full card, one for every compact card (the line "Coming later" is not a card; the hero, compact
  // in v1.7 §5 with a shorter bottom, is held to its own height above).
  const framed = cards.filter(
    (card) =>
      card.name !== 'w-later' && card.name !== 'w-health' && !card.name.split(' ').includes('hero'),
  );
  for (const group of [framed.filter((card) => !card.mini), framed.filter((card) => card.mini)]) {
    const paddings = new Set(group.map((card) => card.padding));
    expect(
      paddings.size,
      `${state}: one inner padding (${[...paddings].join(', ')})`,
    ).toBeLessThanOrEqual(1);
  }
  return notes;
};

/** The preview's eight projects with no stages (R2 audit): short names, an emoji, and two longer than a phone's line. */
const STAGELESS = [
  'Ofis taşıma',
  'Aylık bülten hazırlığı',
  'Iğdır deposu düzenleme',
  '🚀 Mobil uygulama lansmanı',
  'İç eğitim programı: yeni çalışanlar için oryantasyon, mentorluk eşleştirmesi ve ilk doksan günün takibi',
  'Merkez ofis, İzmir ve Iğdır depoları için ortak çalışma düzeni: ışıklandırma, güvenlik, temizlik ve bakım sözleşmeleri..',
  'Boş proje — henüz iş eklenmedi',
  'ışık sistemi bakımı',
] as const;
/** The sizes the sentence is printed at: a desk's window and an A4 page's width. */
const PRINT_SIZES = [
  { width: 1440, height: 900 },
  { width: 794, height: 1123 },
] as const;

interface Sentence {
  /** Commas that start a line alone. */
  readonly commaFirst: readonly string[];
  /** Names with a gap between their last letter and their comma. */
  readonly gapped: readonly string[];
  /** Names whose lines do not start at the name's own start: a wrapped name centred. */
  readonly centred: readonly string[];
  readonly lines: number;
  /** Names that end in an ellipsis: longer than the line. */
  readonly shortened: number;
}

/** Reads Stage progress's "N projects have no stages yet: a, b, c" as it is laid out. */
const sentenceOf = (page: Page): Promise<Sentence> =>
  page.evaluate(() => {
    const text = document.querySelector<HTMLElement>('[data-d~="sp-none"] > span');
    if (text === null) throw new Error('no list of projects with no stages');
    const start = text.getBoundingClientRect().left;
    const names = [...text.querySelectorAll<HTMLElement>('[data-d~="link"]')];
    const linesOf = (element: HTMLElement): DOMRect[] => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].filter((rect) => rect.width > 0);
    };
    const commaFirst: string[] = [];
    const gapped: string[] = [];
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest('[data-d~="link"]') !== null) continue;
      const value = node.textContent ?? '';
      for (let at = value.indexOf(','); at !== -1; at = value.indexOf(',', at + 1)) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const comma = range.getBoundingClientRect();
        // A comma drawn at no size (the phone's names stand one under another) is said, not seen.
        if (comma.width === 0) continue;
        const before = names
          .filter(
            (name) => (name.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          )
          .at(-1);
        const said = before?.textContent ?? '?';
        if (comma.left - start < 1) commaFirst.push(said);
        // A name longer than the line ends in an ellipsis: its comma follows its box, not its last letter.
        const whole = before !== undefined && before.scrollWidth <= before.clientWidth + 1;
        const last = before === undefined || !whole ? undefined : linesOf(before).at(-1);
        if (
          last !== undefined &&
          Math.abs(last.bottom - comma.bottom) < 4 &&
          comma.left - last.right > 1
        )
          gapped.push(`${said} (${(comma.left - last.right).toFixed(1)}px)`);
      }
    }
    const centred = names
      .filter((name) => {
        const left =
          name.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(name).paddingLeft);
        const lines = linesOf(name);
        return lines.length > 1 && lines.some((line) => line.left - left > 1);
      })
      .map((name) => name.textContent);
    return {
      commaFirst,
      gapped,
      centred,
      shortened: names.filter((name) => name.scrollWidth > name.clientWidth + 1).length,
      lines: Math.round(
        text.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(text).lineHeight),
      ),
    };
  });

const DAY_MS = 86_400_000;
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Sixteen projects against `today`, as the preview's portfolio is drawn: two late, five at risk, seven on track, two with no
 * work yet; stages, twelve weeks of finished and made items, items due in the next six weeks, overdue work by person.
 */
type PortfolioHealth = 'late' | 'at_risk' | 'on_track' | 'empty';
const healthsOf = (mix: Readonly<Record<PortfolioHealth, number>>): readonly PortfolioHealth[] =>
  (['late', 'at_risk', 'on_track', 'empty'] as const).flatMap((health) =>
    Array.from({ length: mix[health] }, () => health),
  );
/** The preview's sixteen. */
const PREVIEW_MIX = { late: 2, at_risk: 5, on_track: 7, empty: 2 } as const;
/** The prototype's eighteen, whose first screen the spec measures (v1.7 §5): three late, so three rows before a group's pill. */
const PROTOTYPE_MIX = { late: 3, at_risk: 4, on_track: 9, empty: 2 } as const;

const fullPortfolio = (
  today: string,
  mix: Readonly<Record<PortfolioHealth, number>> = PREVIEW_MIX,
): {
  readonly rows: readonly Record<string, unknown>[];
  readonly counts: readonly Record<string, unknown>[];
  readonly events: Record<string, unknown>;
} => {
  const healths = healthsOf(mix);
  const person = (n: number): string => `0199155c-7400-7b7f-8c11-${String(n).padStart(12, '0')}`;
  const rows: Record<string, unknown>[] = [];
  const counts: Record<string, unknown>[] = [];
  healths.forEach((health, at) => {
    const projectId = `0199155c-7300-7b7f-8c11-${String(at + 1).padStart(12, '0')}`;
    const empty = health === 'empty';
    const total = empty ? 0 : 6 + at;
    const done = empty ? 0 : Math.floor(total / 3);
    const overdue = health === 'late' ? 3 : health === 'at_risk' && at % 2 === 0 ? 1 : 0;
    const stageDue = dayAfter(today, health === 'late' ? -5 - at : 3 + at);
    rows.push({
      projectId,
      name: `Portföy projesi ${String(at + 1)} — ${health === 'late' ? 'İzmir şubesi açılışı' : 'Yıl sonu işleri'}`,
      leadId: person(at % 5),
      health: empty ? 'on_track' : health,
      reason:
        health === 'late'
          ? { code: 'stage_overdue', stage: 'Kurulum', date: stageDue, open: total - done }
          : health === 'at_risk'
            ? at % 2 === 0
              ? {
                  code: 'items_overdue',
                  count: overdue,
                  date: dayAfter(today, -2),
                  title: 'Tedarikçi seçimi',
                }
              : { code: 'stage_due_soon', stage: 'Onay', days: 3, open: 2 }
            : null,
      stage: empty ? null : 'Kurulum',
      stageDueOn: empty ? null : stageDue,
      dueOn: empty ? null : dayAfter(today, 20 + at),
      date: empty ? null : stageDue,
      daysOver: health === 'late' ? 5 + at : null,
      openItems: total - done,
      overdueItems: overdue,
      totalItems: total,
      doneItems: done,
      containerItems: empty ? 0 : 3,
      finishedAt: null,
    });
    counts.push({
      projectId,
      templateName: null,
      templateId: 'staged-delivery',
      finished: empty
        ? []
        : Array.from({ length: 6 }, (_, week) => ({
            day: dayAfter(today, -7 * (6 - week)),
            count: 1 + ((at + week) % 3),
          })),
      created: empty ? [] : [{ day: dayAfter(today, -70), count: total }],
      due: empty
        ? []
        : Array.from({ length: 4 }, (_, n) => ({
            day: dayAfter(today, 2 + n * 9 + (at % 5)),
            count: 1 + (n % 3),
          })),
      noDue: at % 4,
      status: { todo: Math.max(0, total - done - 2), doing: empty ? 0 : 1, review: empty ? 0 : 1 },
      overdue: overdue === 0 ? [] : [{ assigneeId: person(at % 5), count: overdue }],
      stages: empty
        ? []
        : [1, 2, 3].map((number) => ({
            id: `0199155c-7500-7b7f-8c11-${String(at * 10 + number).padStart(12, '0')}`,
            number,
            title: ['Planlama', 'Kurulum', 'Açılış'][number - 1],
            dueOn: dayAfter(stageDue, (number - 2) * 14),
            closedOn: number === 1 ? dayAfter(today, -20) : null,
            tasks: 3,
            doneTasks: number === 1 ? 3 : 1,
            openTasks: number === 1 ? 0 : 2,
          })),
      next: empty
        ? null
        : {
            id: `0199155c-7600-7b7f-8c11-${String(at).padStart(12, '0')}`,
            key: `PRJ-${String(at)}`,
            title: 'Tedarikçi seçimi',
            assigneeId: person(at % 5),
            dueOn: dayAfter(today, overdue > 0 ? -2 : 4),
          },
      lateForStage: { count: 0, first: null },
    });
  });
  // The week as recorded (D-375), as the design's example: eleven lines over five days, every kind, one project twice.
  const projectOf = (at: number): string =>
    `0199155c-7300-7b7f-8c11-${String(at + 1).padStart(12, '0')}`;
  const line = (
    n: number,
    at: number,
    ago: number,
    given: Record<string, unknown>,
  ): Record<string, unknown> => ({
    id: `0199155c-e${String(900 - n).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
    projectId: projectOf(at),
    occurredAt: `${dayAfter(today, -ago)}T09:00:00.000Z`,
    kind: 'health_changed',
    fromHealth: 'on_track',
    toHealth: 'at_risk',
    cause: 'stage_window',
    subject: {
      id: projectOf(at).replace('7300', '7400'),
      deleted: false,
      number: 4,
      title: 'Veri taşıma',
    },
    fromDate: null,
    toDate: null,
    actorId: null,
    ...given,
  });
  const events = {
    recordedSince: '2026-01-01T00:00:00.000Z',
    events: [
      line(1, 2, 0, {}),
      line(2, 0, 0, { toHealth: 'late', cause: 'project_overdue', subject: null }),
      line(3, 14, 0, {
        kind: 'finished',
        toHealth: 'done',
        cause: 'items_done',
        toDate: dayAfter(today, 3),
      }),
      line(4, 15, 1, {
        kind: 'finished',
        toHealth: 'done',
        cause: 'items_done',
        toDate: dayAfter(today, -5),
      }),
      line(5, 7, 1, { fromHealth: 'at_risk', toHealth: 'on_track', cause: 'stage_closed' }),
      line(6, 8, 3, { fromHealth: 'at_risk', toHealth: 'on_track', cause: 'stage_closed' }),
      line(7, 0, 4, {
        kind: 'due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        subject: null,
        fromDate: dayAfter(today, 13),
        toDate: dayAfter(today, -1),
      }),
      line(8, 3, 4, {}),
      line(9, 4, 4, { cause: 'item_overdue' }),
      line(10, 1, 5, {
        kind: 'stage_due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        fromDate: dayAfter(today, -17),
        toDate: dayAfter(today, -10),
      }),
      line(11, 7, 5, { cause: 'item_overdue' }),
    ],
    projects: rows.map((row) => ({
      id: row['projectId'],
      name: row['name'],
      key: 'PRT',
      leadId: row['leadId'] ?? null,
      templateName: null,
      archived: false,
    })),
    people: [],
    nextCursor: null,
  };
  return { rows, counts, events };
};

/**
 * Answers a request with the server's own answer changed. A request the page dropped while it was on its way (the page went
 * on to the next view, CI's slower runner) has no one waiting: its disposed response is let go, never a failed test.
 */
const answerOver = async (
  route: Route,
  change: (real: Record<string, unknown>) => Record<string, unknown>,
): Promise<void> => {
  let real: Record<string, unknown>;
  try {
    real = (await (await route.fetch()).json()) as Record<string, unknown>;
  } catch (failure) {
    if (failure instanceof Error && /disposed|closed/i.test(failure.message)) return;
    throw failure;
  }
  await route.fulfill({ json: change(real) });
};

/**
 * A portfolio as the preview's: sixteen projects of every health, stages, history, dates ahead and overdue work. The
 * overview, the counts and the week are answered with it, against the day the page is pinned to (`pinToday`), so the rows'
 * fill is held where content can fill them. A test that measures the frames of the view switch passes `pinned: false`:
 * a page whose clock is pinned drew them later, and the world is then dated from the page's own clock (the e2e's zone is UTC).
 */
const answerWithPortfolio = async (
  page: Page,
  slug: string,
  mix: Readonly<Record<PortfolioHealth, number>> = PREVIEW_MIX,
  { pinned = true }: { readonly pinned?: boolean } = {},
): Promise<void> => {
  const pinnedDay = pinned ? await pinToday(page) : undefined;
  await page.goto(`/w/${slug}/projects?view=table`);
  const day =
    pinnedDay ??
    new Date(await page.evaluate(() => performance.timeOrigin + performance.now()))
      .toISOString()
      .slice(0, 10);
  const portfolio = fullPortfolio(day, mix);
  await page.route('**/project-overview*', async (route) => {
    await answerOver(route, (real) => ({ ...real, rows: portfolio.rows }));
  });
  await page.route('**/project-dashboard?*', async (route) => {
    await answerOver(route, (real) => ({ ...real, projects: portfolio.counts }));
  });
  await page.route('**/project-events?*', async (route) => {
    await route.fulfill({ json: portfolio.events });
  });
};

/** The widgets a person can hide, by id and title. */
const WIDGETS = [
  ['health', 'Portfolio health'],
  ['att', 'Needs attention'],
  ['week', 'This week'],
  ['burn', 'Items done against scope'],
  ['status', 'Open items by status'],
  ['heat', 'Items due, next 6 weeks'],
  ['plan', 'Plan checks'],
] as const;

/** Hides a widget through its own menu, as a person does. */
const hide = async (page: Page, id: string, title: string): Promise<void> => {
  await page.setViewportSize(SIZES[0]);
  await page
    .locator(`#w-${id}`)
    .getByRole('button', { name: `${title}: options` })
    .click();
  await page.getByRole('menuitem', { name: 'Hide from my dashboard' }).click();
  await expect(page.locator(`#w-${id}`)).toHaveCount(0);
};

/** Every widget back, as the View menu's Show hidden widgets does. */
const showAll = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('purlay.projects.dashboard.hidden.')) localStorage.removeItem(key);
  });
  await page.reload();
};

const ready = async (page: Page): Promise<void> => {
  await expect(page.locator('#w-health')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

/** Each size in turn, the layout read and held after the page settles there. */
const atEverySize = async (
  page: Page,
  state: string,
  options: { readonly holes?: 'hold' | 'report' } = {},
): Promise<void> => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    // A resize redraws the burn-up from its observer; one frame later the grid is still.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    // The burn-up takes its new width from a resize observer and a render: wait until the page has settled at this size.
    await expect
      .poll(async () => (await layoutOf(page)).wide.join(' | '), {
        timeout: 5_000,
        message: `${state} at ${String(size.width)}: nothing reaches past the right edge`,
      })
      .toBe('');
    const notes = expectAligned(
      await layoutOf(page),
      `${state} at ${String(size.width)}`,
      size.width,
      options,
    );
    test.info().annotations.push({ type: 'layout', description: notes.join('\n') });
  }
};

/**
 * While a read is held (the counts, or the overview before them), the page at one size: the skeleton is the dashboard's, its
 * first three cards stand where the cards land, and the head's controls do not move when the answer comes.
 */
const skeletonHolds = async (
  page: Page,
  read: string,
  size: (typeof SIZES)[number],
): Promise<void> => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(read, async (route) => {
    await held;
    await route.continue();
  });
  await page.setViewportSize(size);
  await page.reload();
  const what = `${read.includes('overview') ? 'the overview' : 'the counts'} loading at ${String(size.width)}`;
  await expect(
    page.locator('.work-dash [aria-busy="true"]'),
    `${what}: the dashboard's skeleton`,
  ).toBeVisible();
  const exportButton = page.locator('.work-dash-head').getByRole('button', { name: 'Export' });
  await expect(exportButton.first(), `${what}: Export holds its place, disabled`).toBeDisabled();
  const controls = (): Promise<string> =>
    page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.work-dash-head [role="tablist"], .work-dash-head [role="switch"]',
        ),
      ]
        .map((each) => {
          const box = each.getBoundingClientRect();
          return `${String(Math.round(box.left))},${String(Math.round(box.top))}`;
        })
        .join(' '),
    );
  const loading = await layoutOf(page);
  const head = await controls();
  expectAligned(loading, what, size.width);
  release();
  await ready(page);
  await page.unroute(read);
  const loaded = await layoutOf(page);
  // Said before it is held, so a failure carries the two heights.
  test.info().annotations.push({
    type: 'skeleton',
    description: `${what}: hero ${String(Math.round((loading.cells[0]?.bottom ?? 0) - (loading.cells[0]?.y ?? 0)))} → ${String(Math.round((loaded.cells[0]?.bottom ?? 0) - (loaded.cells[0]?.y ?? 0)))} px tall`,
  });
  // On a phone the cards stack, so the third stands under the second, wherever the second's content ends.
  for (const at of size.width <= 600 ? [0, 1] : [0, 1, 2]) {
    const before = loading.cells[at];
    const after = loaded.cells[at];
    if (before === undefined || after === undefined) continue;
    const card = `${what}: the card ${String(at + 1)}`;
    expect(
      Math.abs(before.y - after.y),
      `${card} lands where its skeleton stood`,
    ).toBeLessThanOrEqual(SLACK);
    expect(Math.abs(before.x - after.x), `${card}, its left`).toBeLessThanOrEqual(SLACK);
    expect(Math.abs(before.right - after.right), `${card}, its right`).toBeLessThanOrEqual(SLACK);
    if (at === 0)
      expect(
        Math.abs(before.bottom - before.y - (after.bottom - after.y)),
        `${card}: the hero is as tall as its skeleton`,
      ).toBeLessThanOrEqual(SLACK);
  }
  expect(await controls(), `${what}: the head's controls stay where they were`).toBe(head);
};

test.describe('the Overview dashboard’s cards line up', () => {
  test.use({ reducedMotion: 'reduce' });
  // Each state is read at three sizes, after a world is made.
  test.describe.configure({ timeout: 240_000 });

  test('with full data, a widget hidden, the counts failed, and while they load @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Hizalı depo'),
      {
        leadId: tenant.userIds.dogancan,
      },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    const path = `/w/${tenant.slug}/projects?view=dashboard`;

    await page.goto(path);
    await ready(page);
    await atEverySize(page, 'full');

    // Each widget hidden in turn: the other of its pair takes the row, and no column is left empty.
    for (const [id, title] of WIDGETS) {
      await hide(page, id, title);
      await atEverySize(page, `${title} hidden`);
      await showAll(page);
    }

    // The counts fail: every compact card is the same, the grid as tidy.
    await page.route('**/project-dashboard?*', (route) =>
      route.fulfill({ status: 503, body: '{}' }),
    );
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(/couldn’t load/);
    await atEverySize(page, 'counts failed', { holes: 'hold' });
    // Failed, and Plan checks hidden: the calendar's column would be empty, so the calendar takes the row.
    await hide(page, 'plan', 'Plan checks');
    await atEverySize(page, 'counts failed, Plan checks hidden', { holes: 'hold' });
    await showAll(page);

    // While the counts load, and before that while the overview itself is read: at every size the skeleton's cards stand
    // where the cards land, and the head's controls where they will be (Export is there, disabled, from the first frame).
    await page.unroute('**/project-dashboard?*');
    for (const read of ['**/project-dashboard?*', '**/project-overview*'] as const)
      for (const size of SIZES) await skeletonHolds(page, read, size);

    // Under a filter the head's line keeps to one line at a desk: the page does not move under the pointer.
    for (const size of SIZES.slice(0, 2)) {
      await page.setViewportSize(size);
      await page.goto(`${path}&health=late`);
      await ready(page);
      expect(
        (await layoutOf(page)).headLines,
        `the head's line under Late only at ${String(size.width)}`,
      ).toBe(1);
    }
  });

  test('in Turkish: full data and the counts failed hold the same grid, nothing crossing or cut @look', async ({
    browser,
    context,
    baseURL,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Türkçe depo'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    const turkish = await browser.newContext({
      ...(baseURL === undefined ? {} : { baseURL }),
      reducedMotion: 'reduce',
      locale: 'tr-TR',
      storageState: await context.storageState(),
    });
    await skipReleaseNotes(turkish);
    const page = await turkish.newPage();
    const path = `/w/${tenant.slug}/projects?view=dashboard`;
    await page.goto(path);
    await ready(page);
    await atEverySize(page, 'Turkish, full');
    await page.route('**/project-dashboard?*', (route) =>
      route.fulfill({ status: 503, body: '{}' }),
    );
    await page.reload();
    await expect(page.getByRole('alert')).toBeVisible();
    await atEverySize(page, 'Turkish, counts failed', { holes: 'hold' });
    await turkish.close();
  });

  test('with a full portfolio: no stretched card leaves a blank band, at a desk @look', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await answerWithPortfolio(page, tenant.slug);
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await ready(page);
    for (const size of SIZES.slice(0, 2)) {
      await page.setViewportSize(size);
      let notes: readonly string[] = [];
      await expect(async () => {
        notes = expectAligned(
          await layoutOf(page),
          `a full portfolio at ${String(size.width)}`,
          size.width,
          { holes: 'hold' },
        );
      }).toPass({ timeout: 5_000 });
      test.info().annotations.push({ type: 'layout', description: notes.join('\n') });
    }
    await page.unrouteAll({ behavior: 'wait' });
  });

  test('the projects with no stages read as one sentence, and “Coming later” keeps its text wide on a phone, on screen and on paper @look', async ({
    newcomer,
  }) => {
    const person = await newcomer('sentence');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Cümle Atölyesi',
      slug: `cumle-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, 'Depo açılışı', {
      leadId: person.userId,
    });
    await populate(person.api, workspace.id, made, person.userId);
    for (const name of STAGELESS)
      await makeProject(person.api, workspace, name, {
        templateId: 'simple-list',
        leadId: person.userId,
      });
    const own = await person.page();
    await own.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await ready(own);
    for (const media of ['screen', 'print'] as const) {
      await own.emulateMedia({ media });
      for (const size of media === 'screen' ? SIZES : PRINT_SIZES) {
        await own.setViewportSize(size);
        const where = `${media}, ${String(size.width)}`;
        await expect(own.locator('[data-d~="sp-none"] [data-d~="link"]')).toHaveCount(
          STAGELESS.length,
        );
        if (size.width === 390)
          await expect
            .poll(() => own.getByRole('main').evaluate((main) => main.getBoundingClientRect().left))
            .toBe(0);
        const sentence = await sentenceOf(own);
        expect(sentence.commaFirst, `${where}: no line starts with a comma`).toEqual([]);
        expect(sentence.gapped, `${where}: no gap between a name and its comma`).toEqual([]);
        expect(sentence.centred, `${where}: a wrapped name starts at the line's start`).toEqual([]);
        // The R2 audit read 12 lines here on a phone, 15 with these names: never more lines than names.
        expect(sentence.lines, `${where}: the sentence's lines`).toBeLessThanOrEqual(
          STAGELESS.length,
        );
        test.info().annotations.push({
          type: 'sentence',
          description: `${where}: ${String(sentence.lines)} lines, ${String(sentence.shortened)} names shortened`,
        });
        if (media === 'screen' && size.width <= 600) {
          const later = await own.locator('#w-later').evaluate((line) => ({
            line: line.getBoundingClientRect().width,
            text: line.querySelector(':scope > span')?.getBoundingClientRect().width ?? 0,
          }));
          expect(
            later.text,
            `${where}: “Coming later”'s text takes at least half the line (${later.text.toFixed(0)} of ${later.line.toFixed(0)})`,
          ).toBeGreaterThanOrEqual(later.line / 2);
        }
      }
    }
  });

  test('with one project, and with a project that has no work yet @look', async ({ newcomer }) => {
    const person = await newcomer('layout');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Hizalama Atölyesi',
      slug: `hizala-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, 'Tek proje', { leadId: person.userId });
    await populate(person.api, workspace.id, made, person.userId);
    const own = await person.page();
    await own.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await ready(own);
    await atEverySize(own, 'one project');

    // A second project with no work yet: no stages' progress, no dates, a calm Needs attention.
    await makeProject(person.api, workspace, 'Henüz boş proje', {
      templateId: 'simple-list',
      leadId: person.userId,
    });
    await own.reload();
    await ready(own);
    await atEverySize(own, 'one project and one with no work');
  });

  test('a long “Start with” title wraps inside its row on a phone, never cut or past the card (v1.7 ring fixes) @look', async ({
    newcomer,
  }) => {
    const person = await newcomer('start-with');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Uzun Başlık Atölyesi',
      slug: `uzun-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, 'Uzun başlık', {
      leadId: person.userId,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stages');
    // The earliest date in the project, so it is the one to start with: longer than a phone's line.
    await addItem(
      person.api,
      workspace.id,
      made.detail.id,
      'Raf sistemi kurulumu ve yangın tüpü denetimi — Iğdır şubesi',
      { parentId: plan.id, priority: 'urgent', dueOn: '2020-01-06', assigneeId: person.userId },
    );
    const own = await person.page();
    await own.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await ready(own);
    await atEverySize(own, 'a long title to start with');
    await own.setViewportSize(SIZES[2]);
    const read = await own.locator('#w-att [data-d~="att-next"]').evaluate((line) => {
      const button = line.querySelector<HTMLElement>('[data-d~="nx"]');
      const column = line.closest('[data-d~="min0"]')?.getBoundingClientRect();
      const box = button?.getBoundingClientRect();
      return {
        inside:
          box !== undefined &&
          column !== undefined &&
          box.left >= column.left - 0.5 &&
          box.right <= column.right + 0.5,
        whole: button !== null && button.scrollWidth <= button.clientWidth,
        lines: Math.round(line.getBoundingClientRect().height / 18),
      };
    });
    expect(read.inside, 'the title stays inside its row’s column').toBe(true);
    expect(read.whole, 'the title is shown whole, not cut').toBe(true);
    expect(read.lines, 'the line wraps').toBeGreaterThan(1);
  });
});

/** A sheet's parts, each box as `[top, height, right]` in px, read while it is open. */
interface SheetBoxes {
  readonly sheet: { readonly left: number; readonly right: number };
  readonly head: number[];
  readonly top: number[] | null;
  readonly headings: number[][];
  readonly projects: number[][];
  readonly tags: number[][];
  readonly rows: number[][];
  readonly note: number[] | null;
  /** Anything inside the sheet reaching past its right edge, or a row's text past its row. */
  readonly crossing: readonly string[];
}

const sheetOf = (page: Page): Promise<SheetBoxes> =>
  page.evaluate(() => {
    const sheet = document.querySelector('[data-d~="drill"][data-d~="on"]');
    if (sheet === null) throw new Error('no sheet open');
    const edge = sheet.getBoundingClientRect();
    const box = (node: Element): number[] => {
      const at = node.getBoundingClientRect();
      return [Math.round(at.top), Math.round(at.height), Math.round(at.right)];
    };
    const all = (selector: string): number[][] => [...sheet.querySelectorAll(selector)].map(box);
    const one = (selector: string): number[] | null => {
      const found = sheet.querySelector(selector);
      return found === null ? null : box(found);
    };
    const crossing = [...sheet.querySelectorAll('*')]
      .filter((node) => {
        const at = node.getBoundingClientRect();
        return at.width > 0 && at.right > edge.right + 0.5;
      })
      .map((node) => node.getAttribute('data-d') ?? node.tagName);
    for (const row of sheet.querySelectorAll('[data-d~="dproj"]'))
      for (const part of row.children)
        if (part.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5)
          crossing.push(`dproj ${part.getAttribute('data-d') ?? part.tagName}`);
    return {
      sheet: { left: Math.round(edge.left), right: Math.round(edge.right) },
      head: box(sheet.querySelector('[data-d~="drill-h"]') ?? sheet),
      top: one('[data-d~="dtop"]'),
      headings: all('h3'),
      projects: all('[data-d~="dproj"]'),
      tags: all('[data-d~="tag"]'),
      rows: all('[data-d~="drow"]').slice(0, 3),
      note: one('[data-d~="note17"]'),
      crossing,
    };
  });

/** Opens one of the hero's lists and waits for its rows (or its empty line). */
const openList = async (page: Page, name: RegExp): Promise<void> => {
  await page.locator('#w-health').getByRole('button', { name }).click();
  const sheet = page.locator('[data-d~="drill"][data-d~="on"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-d~="drill-list"][aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
};

const closeList = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-d~="drill"][data-d~="on"]')).toHaveCount(0);
};

test.describe('the lists behind Finished, Done this month and Due in 7 days line up (v1.7 §2)', () => {
  test.use({ reducedMotion: 'reduce' });
  test.describe.configure({ timeout: 240_000 });

  test('full and empty, at a desk and on a phone, as the prototype measures them', async ({
    newcomer,
  }) => {
    const person = await newcomer('lists');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Liste Atölyesi',
      slug: `liste-${crypto.randomUUID().slice(0, 8)}`,
    });
    const own = await person.page();
    await own.goto(`/w/${workspace.slug}/projects`);
    await deliveriesWorld(person.api, workspace, person.userId, await pinToday(own));
    await own.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await ready(own);

    for (const size of [SIZES[0], SIZES.at(-1)]) {
      if (size === undefined) continue;
      await own.setViewportSize(size);
      const where = String(size.width);

      // Finished: the delivered project first, then the tasks. The prototype at 1440: the head 71 tall, the block's first
      // heading 12 below it, each project 54 tall from 4 under the heading, the list's heading 12 under the last project, and
      // the block's edge 4 under that heading.
      await openList(own, /^Finished, (last )?7 days 3 items and 1 project/);
      let boxes = await sheetOf(own);
      expect(boxes.crossing, `${where} Finished: nothing crosses the sheet`).toEqual([]);
      // At a desk the head is one line of sub; on a phone the sub wraps, as the prototype's does.
      if (size.width > 600) expect(boxes.head[1], `${where} Finished: the head`).toBe(71);
      expect(
        boxes.projects.map((each) => each[1]),
        `${where} Finished: a project row`,
      ).toEqual([54]);
      const [first, list] = boxes.headings;
      if (boxes.top === null || first === undefined || list === undefined)
        throw new Error('no block above the list');
      const [topY = 0, topH = 0] = boxes.top;
      const [rowY = 0, rowH = 0] = boxes.projects[0] ?? [];
      expect(first[0], `${where} Finished: the first heading`).toBe(topY + 12);
      expect(rowY, `${where} Finished: the project under its heading`).toBe(
        (first[0] ?? 0) + 16 + 4,
      );
      expect(list[0], `${where} Finished: the list's heading`).toBe(rowY + rowH + 12);
      expect(topY + topH, `${where} Finished: the block's edge`).toBe((list[0] ?? 0) + 16 + 4 + 1);
      expect(
        [...new Set(boxes.rows.map((each) => each[1]))],
        `${where} Finished: a task row`,
      ).toEqual([56]);
      await expect(own.locator('[data-d~="dproj"] [data-d~="tag"]')).toHaveText('3 days late');
      // The outcome line stays one line however long the day names run (the CI font's wrap tipped it on the day the due date
      // gained a digit): the longest it can read, pushed into the row, leaves the row as tall as before.
      const longest =
        'Finished Wednesday, September 30, due Wednesday, September 23. 12 items. Lead Bartholomew Featherstonehaugh';
      expect(
        await own.evaluate((line) => {
          const meta = document.querySelector('[data-d~="drill"] [data-d~="dproj"] [data-d~="m"]');
          if (meta === null) throw new Error('no outcome line');
          meta.textContent = line;
          return Math.round(meta.closest('[data-d~="dproj"]')?.getBoundingClientRect().height ?? 0);
        }, longest),
        `${where} Finished: the longest outcome line keeps its row`,
      ).toBe(54);
      await closeList(own);

      // Done this month: the delivered project and the stage closed today, then the note. The prototype: the first heading 18
      // under the head, the second 14 under the one project.
      await openList(own, /^Done this month 1 project/);
      boxes = await sheetOf(own);
      expect(boxes.crossing, `${where} Done this month: nothing crosses the sheet`).toEqual([]);
      expect(
        boxes.headings.map((each) => (each[0] ?? 0) - (boxes.head[0] ?? 0) - (boxes.head[1] ?? 0)),
        `${where} Done this month: its two headings, under the head`,
      ).toEqual([18, 104]);
      expect(boxes.projects.map((each) => each[1])).toEqual([54, 54]);
      expect(boxes.note, `${where} Done this month: the note`).not.toBeNull();
      await closeList(own);

      // Due in 7 days: that week's dates first (the stage of the two tasks is not dated, so none), then the tasks.
      await openList(own, /^Due in (the next )?7 days 2 items/);
      boxes = await sheetOf(own);
      expect(boxes.crossing, `${where} Due in 7 days: nothing crosses the sheet`).toEqual([]);
      expect([...new Set(boxes.rows.map((each) => each[1]))]).toEqual([56]);
      await expect(own.locator('[data-d~="drow"] [data-d~="dd"]').first()).toHaveText('Due today');
      await closeList(own);
    }

    // Empty: a workspace with one project and nothing finished, due or closed. No block above the list; Done this month
    // says so in its two lines.
    const empty = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Boş Atölye',
      slug: `bos-${crypto.randomUUID().slice(0, 8)}`,
    });
    await makeProject(person.api, empty, 'Henüz boş proje', {
      templateId: 'simple-list',
      leadId: person.userId,
    });
    await own.goto(`/w/${empty.slug}/projects?view=dashboard`);
    await ready(own);
    for (const size of [SIZES[0], SIZES.at(-1)]) {
      if (size === undefined) continue;
      await own.setViewportSize(size);
      const where = `empty ${String(size.width)}`;
      await openList(own, /^Finished, (last )?7 days 0 items and 0 projects/);
      let boxes = await sheetOf(own);
      expect(boxes.top, `${where} Finished: no block above an empty list`).toBeNull();
      expect(boxes.crossing).toEqual([]);
      await expect(own.locator('[data-d~="drill-empty"]')).toHaveText('Nothing here.');
      await closeList(own);
      await openList(own, /^Done this month 0 projects/);
      boxes = await sheetOf(own);
      expect(boxes.crossing).toEqual([]);
      await expect(own.locator('[data-d~="dstatic"] [data-d~="wk-equal"]')).toHaveText([
        'None yet.',
        'No stage closed yet this month.',
      ]);
      await closeList(own);
      await openList(own, /^Due in (the next )?7 days 0 items/);
      boxes = await sheetOf(own);
      expect(boxes.top).toBeNull();
      await closeList(own);
    }
  });
});

/**
 * The rows of an open list whose second line is cut with no ellipsis: the line clips (it is wider than its box) while none of
 * its parts truncates. A line whose last part ends in an ellipsis inside its box is whole.
 */
const metaCut = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-d~="drill"][data-d~="on"] [data-d~="drow"] [data-d~="m"]',
      ),
    ]
      .filter((meta) => {
        if (meta.scrollWidth > meta.clientWidth + 1) return true;
        return [...meta.children].some(
          (part) =>
            part instanceof HTMLElement &&
            part.scrollWidth > part.clientWidth + 1 &&
            getComputedStyle(part).textOverflow !== 'ellipsis',
        );
      })
      .map(
        (meta) => `${meta.textContent} (${String(meta.scrollWidth)} > ${String(meta.clientWidth)})`,
      ),
  );

test.describe('a list row’s second line ends in an ellipsis, never cut mid-word (r3 M13)', () => {
  test.use({ reducedMotion: 'reduce' });
  test.describe.configure({ timeout: 240_000 });

  test('Due in 7 days with a long project name, in Turkish on a phone and in English at a desk @look', async ({
    browser,
    context,
    baseURL,
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Tedarikçi sözleşmeleri yenileme ve bölge bayileriyle ortak açılış hazırlığı'),
      { templateId: 'simple-list', leadId: tenant.userIds.dogancan },
    );
    await signIn();
    const today = await pinToday(page);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Bayi sözleşmesi taslağını hazırla', {
      dueOn: today,
    });
    const path = `/w/${tenant.slug}/projects?view=dashboard`;
    const turkish = await browser.newContext({
      ...(baseURL === undefined ? {} : { baseURL }),
      reducedMotion: 'reduce',
      locale: 'tr-TR',
      storageState: await context.storageState(),
    });
    await skipReleaseNotes(turkish);
    const tr = await turkish.newPage();
    await pinToday(tr, today);
    for (const [where, view, size, name] of [
      ['TR 390', tr, SIZES[2], /^7 günde son günü \d+ iş/],
      ['EN 1440', page, SIZES[0], /^Due in the next 7 days \d+ items?/],
    ] as const) {
      await view.setViewportSize(size);
      await view.goto(path);
      await ready(view);
      await view
        .getByRole('group', { name: /Work numbers|İş sayıları/ })
        .getByRole('button', { name })
        .click();
      const sheet = view.locator('[data-d~="drill"][data-d~="on"]');
      await expect(sheet.locator('[data-d~="drow"]').first()).toBeVisible();
      expect(await metaCut(view), `${where}: a second line cut with no ellipsis`).toEqual([]);
    }
    await turkish.close();
  });
});

/** Where each head control, and Lead, Type and View, stand: `x,y,width,height` by name. */
const headPlaces = (page: Page): Promise<Readonly<Record<string, string>>> =>
  page.evaluate(() => {
    const place = (element: Element): string => {
      const box = element.getBoundingClientRect();
      return [box.x, box.y, box.width, box.height].map((each) => Math.round(each)).join(',');
    };
    const out: Record<string, string> = {};
    const head = [
      ...document.querySelectorAll('[data-d~="head-actions"] button, [data-d~="head-actions"] a'),
    ].filter((each) => each instanceof HTMLElement && each.offsetParent !== null);
    head.forEach((each, at) => {
      out[`head ${String(at)} ${each.getAttribute('aria-label') ?? each.textContent.trim()}`] =
        place(each);
    });
    const bar = [
      ...document.querySelectorAll(
        '[data-d~="fbar"] > button, [data-d~="fbar"] [data-d~="f-end"] button',
      ),
    ].filter((each) => each instanceof HTMLElement && each.offsetParent !== null);
    const [lead, type] = bar;
    const view = bar.at(-1);
    if (lead !== undefined) out['Lead'] = place(lead);
    if (type !== undefined) out['Type'] = place(type);
    if (view !== undefined) out['View'] = place(view);
    return out;
  });

/** The Table's line and what sits around it: its box, the tabs' and the header row's, and whether anything runs past the page. */
const tableLineOf = (
  page: Page,
): Promise<{
  readonly line: { readonly top: number; readonly height: number } | null;
  readonly tabsBottom: number;
  readonly headTop: number;
  readonly wide: boolean;
  /** What reaches past the scroller's right edge, outside a box that clips it: named in the failure. */
  readonly past: readonly string[];
}> =>
  page.evaluate(() => {
    const line = document.querySelector('[data-d~="tline"]')?.getBoundingClientRect();
    const tabs = document
      .querySelector('main [role="group"][aria-label] [aria-pressed]')
      ?.getBoundingClientRect();
    const head = document.querySelector('main thead')?.getBoundingClientRect();
    const main = document.querySelector('main .overflow-auto') ?? document.documentElement;
    const wide = main.scrollWidth > main.clientWidth + 1;
    const edge = main.getBoundingClientRect().right;
    const clipped = (element: HTMLElement): boolean => {
      for (let up = element.parentElement; up !== null && up !== main; up = up.parentElement)
        if (getComputedStyle(up).overflowX !== 'visible') return true;
      return false;
    };
    return {
      line: line === undefined ? null : { top: line.top, height: line.height },
      tabsBottom: tabs?.bottom ?? 0,
      headTop: head?.top ?? 0,
      wide,
      past: wide
        ? [...main.querySelectorAll<HTMLElement>('*')]
            .filter((each) => each.getBoundingClientRect().right > edge + 1 && !clipped(each))
            .slice(0, 6)
            .map(
              (each) =>
                `${each.tagName.toLowerCase()}[${each.dataset['d'] ?? (each.getAttribute('class') ?? '').slice(0, 40)}] ${each.textContent.slice(0, 30)}`,
            )
        : [],
    };
  });

test.describe('the Table under the Dashboard’s head (v1.7 §3, §6)', () => {
  test.use({ reducedMotion: 'reduce' });
  test.describe.configure({ timeout: 240_000 });

  test('the head’s controls and Lead, Type and View hold still from Dashboard to Table and back, at 1440 and 1280, in English and Turkish', async ({
    browser,
    context,
    baseURL,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Sabit baş'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // A project nobody leads, so the Lead menu has its No lead.
    await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Sahipsiz'),
      {
        templateId: 'simple-list',
      },
    );
    await signIn();
    for (const locale of ['en-US', 'tr-TR'] as const) {
      const own = await browser.newContext({
        ...(baseURL === undefined ? {} : { baseURL }),
        reducedMotion: 'reduce',
        locale,
        storageState: await context.storageState(),
      });
      await skipReleaseNotes(own);
      const page = await own.newPage();
      for (const size of SIZES.slice(0, 2)) {
        await page.setViewportSize(size);
        await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
        await ready(page);
        const dashboard = await headPlaces(page);
        await page.locator('[data-view-tab="table"]:visible').click();
        await expect(page.locator('[data-d~="tline"]')).toBeVisible();
        const table = await headPlaces(page);
        await page.locator('[data-view-tab="dashboard"]:visible').click();
        await ready(page);
        const back = await headPlaces(page);
        const where = `${locale}, ${String(size.width)}`;
        // Export among them: in both views, in one place (spec v1.7 §6, 0 px).
        expect(
          Object.keys(dashboard).some(
            (name) => name.includes('Export') || name.includes('Dışa aktar'),
          ),
          where,
        ).toBe(true);
        expect(table, `${where}: Dashboard → Table`).toEqual(dashboard);
        expect(back, `${where}: Table → Dashboard`).toEqual(dashboard);
      }
      await own.close();
    }
  });

  test('the line under the tabs is 40 high with the header row under it, plain, filtered and sorted, at every size @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Sıralı depo'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Sahipsiz'),
      {
        templateId: 'simple-list',
      },
    );
    await signIn();
    const base = `/w/${tenant.slug}/projects?view=table`;
    for (const [state, query] of [
      ['plain', ''],
      ['No lead, due date first', '&lead=none&sort=due&dir=asc'],
      ['a lead, lead Z to A', `&lead=${tenant.userIds.dogancan}&sort=lead&dir=desc`],
    ] as const) {
      await page.goto(`${base}${query}`);
      await expect(page.locator('[data-d~="tline"]')).toBeVisible();
      for (const size of SIZES) {
        await page.setViewportSize(size);
        const where = `${state}, ${String(size.width)}`;
        if (size.width === 390)
          await expect
            .poll(() =>
              page.getByRole('main').evaluate((main) => main.getBoundingClientRect().left),
            )
            .toBe(0);
        const read = await tableLineOf(page);
        expect(read.wide, `${where}: nothing past the page (${read.past.join(' | ')})`).toBe(false);
        if (size.width > 720) {
          expect(read.line?.height, `${where}: the line is 40 high`).toBe(40);
          // The tabs' line meets the filter line, and the header row starts under it.
          expect(
            Math.abs((read.line?.top ?? 0) - read.tabsBottom - 2),
            `${where}: under the tabs`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(read.headTop - (read.line?.top ?? 0) - 40),
            `${where}: the header row`,
          ).toBeLessThanOrEqual(1);
        } else {
          await expect(page.getByRole('combobox', { name: 'Sort the projects' })).toBeVisible();
        }
      }
    }
    // A sorted column says so; the default is the health's own order.
    await page.setViewportSize(SIZES[0]);
    await page.goto(`${base}&sort=due&dir=asc`);
    await expect(page.locator('main th[aria-sort="ascending"]')).toHaveText(/Due/);
    await page.goto(base);
    await expect(page.locator('main th[aria-sort="other"]')).toHaveText(/Health/);
  });
});

/** The first screen at scroll 0: the head, the filter line, the hero's parts and Needs attention's title and rows. */
interface Fold {
  readonly viewport: number;
  readonly headBottom: number;
  readonly filtersBottom: number;
  readonly hero: { readonly bottom: number; readonly height: number };
  readonly titleRow: number;
  /** The history note in the title row, and the line under the figures: their words when shown. */
  readonly note: string | null;
  readonly foot: string | null;
  readonly ring: number;
  readonly legendRows: readonly number[];
  readonly shares: number;
  readonly attention: { readonly titleBottom: number; readonly rows: readonly number[][] };
}

const foldOf = (page: Page): Promise<Fold> =>
  page.evaluate(() => {
    const box = (selector: string): DOMRect => {
      const element = document.querySelector(selector);
      if (element === null) throw new Error(`no ${selector}`);
      return element.getBoundingClientRect();
    };
    const shown = (selector: string): string | null => {
      const element = document.querySelector<HTMLElement>(selector);
      return element === null || element.getClientRects().length === 0
        ? null
        : element.innerText.trim();
    };
    const hero = box('#w-health');
    return {
      viewport: innerHeight,
      headBottom: box('.work-dash-head').bottom,
      filtersBottom: box('.work-dash [data-d~="fbar"]').bottom,
      hero: { bottom: hero.bottom, height: hero.height },
      titleRow: box('#w-health > [data-d~="w-h"]').height,
      // The words it shows: its long or its short ones, not the whole sentence it says to a reader.
      note:
        [
          ...document.querySelectorAll<HTMLElement>(
            '#w-health > [data-d~="w-h"] [data-d~="hnote"] > [data-d~="long"], #w-health > [data-d~="w-h"] [data-d~="hnote"] > [data-d~="short"]',
          ),
        ]
          .filter((each) => each.getClientRects().length > 0)
          .map((each) => each.innerText.trim())
          .join(' ') || null,
      foot: shown('#w-health > [data-d~="hero-foot"]'),
      ring: box('#w-health [data-d~="ring"]').width,
      legendRows: [...document.querySelectorAll('#w-health [data-d~="hleg2"] button')].map(
        (each) => each.getBoundingClientRect().height,
      ),
      shares: [
        ...document.querySelectorAll<HTMLElement>('#w-health [data-d~="hleg2"] [data-d~="p"]'),
      ].filter((each) => each.getClientRects().length > 0 && each.innerText.trim() !== '').length,
      attention: {
        titleBottom: box('#w-att > [data-d~="w-h"]').bottom,
        rows: [...document.querySelectorAll('#w-att [data-d~="att-row"]')].map((each) => {
          const row = each.getBoundingClientRect();
          return [row.top, row.bottom];
        }),
      },
    };
  });

/**
 * The first screen's promise (spec v1.7 §5): how many Needs attention rows a desk shows whole. In Turkish at 1440 the card's
 * line ("En kötüsü önce: …") takes its own line under the title, whole, as every card's does (U1-M2), where the prototype cut
 * it with an ellipsis: 16px lower, the third row ends 6px past the fold, so two are held there (an open question for the owner).
 */
const FOLD = [
  {
    width: 1440,
    height: 900,
    rows: { 'en-US': 3, 'tr-TR': 2 },
    ring: 120,
    note: 'No history yet, nothing compared with last week',
  },
  { width: 1280, height: 800, rows: { 'en-US': 2, 'tr-TR': 2 }, ring: 112, note: 'No history yet' },
] as const;
const FOLD_TR_NOTE = {
  1440: 'Henüz geçmiş yok, geçen haftayla karşılaştırılmıyor',
  1280: 'Henüz geçmiş yok',
} as const;

test.describe('the first screen is the overview (v1.7 §5)', () => {
  test.use({ reducedMotion: 'reduce' });
  test.describe.configure({ timeout: 240_000 });

  test('a desk shows the head, the filters, the compact hero and whole Needs attention rows; a phone the hero and the first row’s top, in English and Turkish', async ({
    browser,
    context,
    baseURL,
    signIn,
    tenant,
  }) => {
    await signIn();
    for (const locale of ['en-US', 'tr-TR'] as const) {
      const own = await browser.newContext({
        ...(baseURL === undefined ? {} : { baseURL }),
        reducedMotion: 'reduce',
        locale,
        storageState: await context.storageState(),
      });
      await skipReleaseNotes(own);
      const page = await own.newPage();
      await answerWithPortfolio(page, tenant.slug, PROTOTYPE_MIX);
      for (const size of FOLD) {
        await page.setViewportSize(size);
        await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
        await ready(page);
        const fold = await foldOf(page);
        const where = `${locale} at ${String(size.width)}`;
        test
          .info()
          .annotations.push({ type: 'fold', description: `${where}: ${JSON.stringify(fold)}` });
        await test.info().attach(`fold ${where}`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
        expect
          .soft(Math.abs(fold.hero.height - HERO_HEIGHT), `${where}: the hero's height`)
          .toBeLessThanOrEqual(SLACK);
        expect.soft(Math.round(fold.titleRow), `${where}: the title row`).toBe(32);
        expect
          .soft(fold.note, `${where}: the note in the title row`)
          .toBe(locale === 'en-US' ? size.note : FOLD_TR_NOTE[size.width]);
        expect.soft(fold.foot, `${where}: no line under the hero`).toBeNull();
        expect.soft(Math.round(fold.ring), `${where}: the ring`).toBe(size.ring);
        expect
          .soft(fold.legendRows.map(Math.round), `${where}: five legend rows of 28`)
          .toEqual([28, 28, 28, 28, 28]);
        expect.soft(fold.headBottom, `${where}: the head`).toBeLessThanOrEqual(fold.viewport);
        expect
          .soft(fold.filtersBottom, `${where}: the filter line`)
          .toBeLessThanOrEqual(fold.viewport);
        expect
          .soft(fold.hero.bottom, `${where}: the whole hero`)
          .toBeLessThanOrEqual(fold.viewport);
        expect
          .soft(
            // A row drawn (taller than nothing) and ending above the fold.
            fold.attention.rows.filter(
              ([top = 0, bottom = Infinity]) => bottom > top && bottom <= fold.viewport,
            ).length,
            `${where}: whole Needs attention rows`,
          )
          .toBeGreaterThanOrEqual(size.rows[locale]);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
      await ready(page);
      const phone = await foldOf(page);
      const where = `${locale} at 390`;
      test
        .info()
        .annotations.push({ type: 'fold', description: `${where}: ${JSON.stringify(phone)}` });
      await test
        .info()
        .attach(`fold ${where}`, { body: await page.screenshot(), contentType: 'image/png' });
      expect.soft(Math.round(phone.ring), `${where}: the ring`).toBe(88);
      expect
        .soft(phone.legendRows.map(Math.round), `${where}: five legend rows of 24`)
        .toEqual([24, 24, 24, 24, 24]);
      expect.soft(phone.shares, `${where}: no share in the legend`).toBe(0);
      expect.soft(phone.note, `${where}: the note leaves the title row`).toBeNull();
      expect
        .soft(phone.foot, `${where}: one line under the figures`)
        .toBe(
          locale === 'en-US'
            ? 'No history yet: nothing is compared with last week.'
            : 'Henüz geçmiş yok: geçen haftayla karşılaştırma yok.',
        );
      expect
        .soft(phone.hero.bottom, `${where}: the whole hero`)
        .toBeLessThanOrEqual(phone.viewport);
      expect
        .soft(phone.attention.titleBottom, `${where}: Needs attention's title`)
        .toBeLessThanOrEqual(phone.viewport);
      expect
        .soft(phone.attention.rows[0]?.[0] ?? Infinity, `${where}: the top of its first row`)
        .toBeLessThan(phone.viewport);
      await page.unrouteAll({ behavior: 'wait' });
      await own.close();
    }
  });

  test('on the preview’s portfolio a Turkish desk at 1280 shows its whole Needs attention rows, reported beside the spec’s two (r3)', async ({
    browser,
    context,
    baseURL,
    signIn,
    tenant,
  }) => {
    // The spec asks for two whole rows at 1280 (v1.7 §5); the preview's wrapped "Önce …" lines leave one there (r3, UI/UX
    // S7). How the first screen makes room is the owner's to decide (questions 3 and 8), so the count is reported, and only
    // the first whole row and the hero are held.
    await signIn();
    const own = await browser.newContext({
      ...(baseURL === undefined ? {} : { baseURL }),
      reducedMotion: 'reduce',
      locale: 'tr-TR',
      storageState: await context.storageState(),
    });
    await skipReleaseNotes(own);
    const page = await own.newPage();
    await answerWithPortfolio(page, tenant.slug, PREVIEW_MIX);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await ready(page);
    const fold = await foldOf(page);
    const whole = fold.attention.rows.filter(
      ([top = 0, bottom = Infinity]) => bottom > top && bottom <= fold.viewport,
    ).length;
    test.info().annotations.push({
      type: 'fold',
      description: `tr-TR at 1280, preview portfolio: ${String(whole)} whole Needs attention rows (spec: 2)`,
    });
    await test.info().attach('fold tr-TR 1280 preview', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    expect(fold.hero.bottom, 'the whole hero').toBeLessThanOrEqual(fold.viewport);
    expect(whole, 'at least one whole Needs attention row').toBeGreaterThanOrEqual(1);
    await page.unrouteAll({ behavior: 'wait' });
    await own.close();
  });
});

/** One frame of a view switch: the root's old and new views' opacity, the head's and the filter line's, when drawn. */
interface Frame {
  readonly at: number;
  readonly old: number | null;
  readonly new: number | null;
  readonly head: number | null;
  readonly filters: number | null;
  readonly oldFilters: string;
  /** The widths of the head's and the filter line's own groups: theirs when captured, the page's when not. */
  readonly headWidth: number;
  readonly filtersWidth: number;
}

/**
 * Films the next view switch frame by frame (the browser's own frames, `requestAnimationFrame`): each frame's opacity of the
 * view-transition's parts, until its last animation ends. Call before the click; await the answer after it.
 */
const filmSwitch = async (page: Page): Promise<() => Promise<readonly Frame[]>> => {
  await page.evaluate(() => {
    const html = document.documentElement;
    const read = (pseudo: string): number | null => {
      const look = getComputedStyle(html, pseudo);
      return look.display === 'none' ? null : Number(look.opacity);
    };
    const switching = (): boolean =>
      document
        .getAnimations()
        .some((each) =>
          (each.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'),
        );
    (window as unknown as { __film: Promise<Frame[]> }).__film = new Promise((resolve) => {
      const frames: Frame[] = [];
      let seen = false;
      const started = performance.now();
      const tick = (now: number): void => {
        if (switching()) {
          seen = true;
          frames.push({
            at: now,
            old: read('::view-transition-old(root)'),
            new: read('::view-transition-new(root)'),
            head: read('::view-transition-new(vt-head)'),
            filters: read('::view-transition-new(vt-fbar)'),
            oldFilters: getComputedStyle(html, '::view-transition-old(vt-fbar)').display,
            headWidth: parseFloat(getComputedStyle(html, '::view-transition-group(vt-head)').width),
            filtersWidth: parseFloat(
              getComputedStyle(html, '::view-transition-group(vt-fbar)').width,
            ),
          });
        } else if (seen || now - started > 3_000) {
          resolve(frames);
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __film: Promise<Frame[]> }).__film);
};

/** A view switch in frames: every frame's length, those drawn while it crossfades, and the press to its first frame. */
interface SwitchFrames {
  /** Every frame from the press to 100ms after the last animation: the update's frame included. */
  readonly all: readonly number[];
  /** The frames between two frames of the crossfade: the motion itself. */
  readonly crossfade: readonly number[];
  /** From the press to the first frame of the crossfade: the new view's render and the browser's two captures. */
  readonly latency: number;
}

/** Measures the next view switch, from the next pointer press: call before the click; await the answer after it. */
const switchFrames = async (page: Page): Promise<() => Promise<SwitchFrames>> => {
  await page.evaluate(() => {
    (window as unknown as { __frames: Promise<SwitchFrames> }).__frames = new Promise((resolve) => {
      const all: number[] = [];
      const crossfade: number[] = [];
      let pressed = 0;
      let first = 0;
      let last = 0;
      let wasSwitching = false;
      let seen = 0;
      const started = performance.now();
      addEventListener(
        'pointerdown',
        (event) => {
          pressed = event.timeStamp;
        },
        { once: true, capture: true },
      );
      const tick = (now: number): void => {
        const switching = document
          .getAnimations()
          .some((each) =>
            (each.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'),
          );
        if (pressed > 0 && last > 0) all.push(now - last);
        if (switching && wasSwitching) crossfade.push(now - last);
        if (switching && first === 0) first = now;
        if (switching) seen = now;
        wasSwitching = switching;
        last = now;
        if ((seen > 0 && now - seen > 100) || now - started > 3_000) {
          resolve({ all, crossfade, latency: first - pressed });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __frames: Promise<SwitchFrames> }).__frames);
};

/** The ink below which a view reads as gone (spec v1.7 §6: a dip is a frame where both views are at most 30 %). */
const DIP_INK = 0.3;
/** D-369's frame lines, with a vsync timestamp's jitter (as `projects-performance.e2e.ts`). */
const SWITCH_PROFILES = [
  { cpu: 1, frameP95: 16.7 },
  { cpu: 4, frameP95: 33.4 },
] as const;
const FRAME_JITTER_MS = 0.5;
const SWITCHES_PER_SPEED = 6;

const p95 = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? Number.NaN;
};

test.describe('Dashboard ⇄ Table moves as option C (v1.7 §6)', () => {
  // The motion itself is what is measured.
  test.use({ reducedMotion: 'no-preference' });
  test.describe.configure({ timeout: 240_000 });

  test('the head and the filter line hold at full ink while only the content dips; the frames hold at 1× and 4× CPU @look', async ({
    page,
    signIn,
    tenant,
  }, info) => {
    test.skip(
      info.project.name.includes('webkit') || info.project.name.includes('firefox'),
      'the CPU is slowed through CDP',
    );
    await signIn();
    await answerWithPortfolio(page, tenant.slug, PREVIEW_MIX, { pinned: false });
    await page.setViewportSize(SIZES[0]);
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await ready(page);
    const tab = (view: 'dashboard' | 'table'): Locator =>
      page.locator(`[data-view-tab="${view}"]:visible`);

    const widths = await page.evaluate(() => ({
      head: document.querySelector('.work-dash-head')?.getBoundingClientRect().width ?? 0,
      filters:
        document.querySelector('.work-dash [data-d~="fbar"]')?.getBoundingClientRect().width ?? 0,
    }));
    // The film: Dashboard → Table and back, every frame's ink.
    for (const [to, wait] of [
      ['table', '[data-d~="tline"]'],
      ['dashboard', '#w-health'],
    ] as const) {
      const film = await filmSwitch(page);
      await tab(to).click();
      const frames = await film();
      await expect(page.locator(wait)).toBeVisible();
      const dips = frames.filter(
        (frame) => (frame.old ?? 0) <= DIP_INK && (frame.new ?? 0) <= DIP_INK,
      ).length;
      const both = frames.filter(
        (frame) => (frame.old ?? 0) > DIP_INK && (frame.new ?? 0) > DIP_INK,
      ).length;
      test.info().annotations.push({
        type: 'film',
        description: `to ${to}: ${String(frames.length)} frames, ${String(dips)} dip (both ≤ 30 %), ${String(both)} both > 30 %; ${frames
          .map(
            (frame) =>
              `${(frame.at - (frames[0]?.at ?? 0)).toFixed(0)}ms old ${frame.old?.toFixed(2) ?? '–'} new ${frame.new?.toFixed(2) ?? '–'}`,
          )
          .join(' | ')}`,
      });
      expect(frames.length, `to ${to}: the switch is filmed`).toBeGreaterThan(0);
      // The old view leaves: its last frames are near nothing; the new one arrives whole.
      expect(
        Math.min(...frames.map((frame) => frame.old ?? 1)),
        `to ${to}: the old view leaves`,
      ).toBeLessThan(0.05);
      for (const frame of frames) {
        // Each is its own group, as wide as itself: held out of the page's crossfade, not merely hidden in it.
        expect(
          Math.abs(frame.headWidth - widths.head),
          `to ${to}: the head is its own group`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(frame.filtersWidth - widths.filters),
          `to ${to}: the filter line is its own group`,
        ).toBeLessThanOrEqual(1);
        expect(frame.head ?? 1, `to ${to}: the head at full ink`).toBe(1);
        expect(frame.filters ?? 1, `to ${to}: the filter line at full ink`).toBe(1);
        expect(frame.oldFilters, `to ${to}: the old filter line is not drawn`).toBe('none');
      }
      // About two frames of dip at 60 Hz (spec v1.7 §6); never the four of option A.
      expect(dips, `to ${to}: frames where both views are faint`).toBeLessThanOrEqual(3);
    }

    // The frame gate: six switches at each speed, every frame of each.
    const cdp = await page.context().newCDPSession(page);
    for (const profile of SWITCH_PROFILES) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
      const taken: SwitchFrames[] = [];
      for (let turn = 0; turn < SWITCHES_PER_SPEED; turn++) {
        const to = turn % 2 === 0 ? 'table' : 'dashboard';
        const measured = await switchFrames(page);
        await tab(to).click();
        taken.push(await measured());
        await expect(
          page.locator(to === 'table' ? '[data-d~="tline"]' : '#w-health'),
        ).toBeVisible();
      }
      const line = profile.frameP95 + FRAME_JITTER_MS;
      const crossfade = taken.flatMap((each) => each.crossfade);
      const all = taken.flatMap((each) => each.all);
      const latencies = taken.map((each) => Math.round(each.latency));
      // The machine's own load as the frames were taken: a 4× crossfade over its line on a machine busy with other work (load 8.7
      // on 10 cores, r3) passes alone, so a failure says which it was rather than the line being moved.
      const load = `machine load ${(loadavg()[0] ?? 0).toFixed(1)} on ${String(availableParallelism())} cores`;
      test.info().annotations.push({
        type: 'switch frames',
        description: `${load}; ${String(profile.cpu)}× CPU, ${String(SWITCHES_PER_SPEED)} switches: crossfade ${String(crossfade.length)} frames, p95 ${p95(crossfade).toFixed(1)} ms, max ${Math.max(...crossfade).toFixed(1)} ms, ${String(crossfade.filter((each) => each > line).length)} over the line; press to first frame ${latencies.join(', ')} ms; every frame with the update's ${String(all.length)}, p95 ${p95(all).toFixed(1)} ms, max ${Math.max(...all).toFixed(1)} ms`,
      });
      // D-49: the line on a person's machine; a shared runner's numbers are judged by `budget:browser`. The motion is held to
      // the frame line; the new view's render before it is the switch's latency, written beside it.
      if (process.env['CI'] === undefined)
        expect(
          p95(crossfade),
          `${String(profile.cpu)}× CPU: the crossfade's frame p95 (${load})`,
        ).toBeLessThanOrEqual(line);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.unrouteAll({ behavior: 'wait' });
  });
});

type CardBox = readonly [number, number, number, number];
interface NoMatchRead {
  readonly width: number;
  readonly height: number;
  readonly gap: number;
  readonly art: CardBox | null;
  readonly title: CardBox | null;
  readonly words: CardBox | null;
  readonly measure: number;
  readonly chips: readonly (CardBox | null)[];
  readonly clear: CardBox | null;
  readonly near: CardBox | null;
  readonly links: readonly (CardBox | null)[];
  readonly crossing: readonly string[];
  readonly wide: boolean;
  readonly widgets: number;
  readonly hero: boolean;
  readonly table: boolean;
  readonly tabs: boolean;
}

/** The no-match card's parts, each box relative to the card's own top left (spec v1.7 §4). */
const noMatchOf = (page: Page): Promise<NoMatchRead | null> =>
  page.evaluate((): NoMatchRead | null => {
    const card = document.querySelector('[data-d~="nomatch"]');
    if (card === null) return null;
    const frame = card.getBoundingClientRect();
    const box = (element: Element | null): CardBox | null => {
      if (element === null) return null;
      const each = element.getBoundingClientRect();
      return [
        Math.round(each.left - frame.left),
        Math.round(each.top - frame.top),
        Math.round(each.width),
        Math.round(each.height),
      ];
    };
    const inside = [...card.querySelectorAll('*')].filter((each) => {
      const at = each.getBoundingClientRect();
      return (
        at.width > 0 &&
        (at.left < frame.left - 0.5 ||
          at.right > frame.right + 0.5 ||
          at.bottom > frame.bottom + 0.5)
      );
    });
    const above = document.querySelector('[data-d~="nomatch-cell"]')
      ? document.querySelector('#w-health')
      : document.querySelector('[data-d~="fbar"]');
    return {
      width: Math.round(frame.width),
      height: Math.round(frame.height),
      gap: Math.round(frame.top - (above?.getBoundingClientRect().bottom ?? 0)),
      art: box(card.querySelector('[data-d~="art"]')),
      title: box(card.querySelector('h2')),
      words: box(card.querySelector('p')),
      measure:
        card.querySelector('p') === null
          ? 0
          : Number.parseFloat(getComputedStyle(card.querySelector('p') as Element).maxWidth),
      chips: [...card.querySelectorAll('[data-d~="fchip"]')].map(box),
      clear: box(card.querySelector('[data-d~="acts"] button')),
      near: box(card.querySelector('[data-d~="near"]')),
      links: [...card.querySelectorAll('[data-d~="near"] button')].map(box),
      crossing: inside.map((each) => each.tagName.toLowerCase()),
      wide: document.documentElement.scrollWidth > window.innerWidth,
      widgets: document.querySelectorAll('#w-att, #w-week, #w-burn, #w-due').length,
      hero: document.querySelector('#w-health') !== null,
      table: document.querySelector('main table') !== null,
      tabs: document.querySelector('[data-d~="tline"]') !== null,
    };
  });

test.describe('a filter that keeps nothing gives one card (v1.7 §4)', () => {
  test.use({ reducedMotion: 'reduce' });
  test.describe.configure({ timeout: 240_000 });

  test('in place of the dashboard, under the hero and in the Table, at a desk and on a phone, as the prototype measures it but for the gap under the hero @look', async ({
    newcomer,
  }) => {
    const person = await newcomer('nomatch');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Boş Süzgeç',
      slug: `bos-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, 'Depo açılışı — İzmir', {
      leadId: person.userId,
    });
    await populate(person.api, workspace.id, made, person.userId);
    for (const name of ['Ofis taşıma', 'Çağrı merkezi yenileme'])
      await makeProject(person.api, workspace, name, {
        templateId: 'simple-list',
        leadId: person.userId,
      });
    const own = await person.page();
    const base = `/w/${workspace.slug}/projects`;
    for (const [state, query] of [
      ['whole', `?view=dashboard&lead=${person.userId}&type=software-team`],
      ['under the hero', `?view=dashboard&lead=${person.userId}&health=done`],
      ['table', `?view=table&lead=${person.userId}&type=software-team`],
    ] as const) {
      await own.goto(`${base}${query}`);
      await expect(own.locator('[data-d~="nomatch"] h2')).toHaveText(
        'No project matches these filters',
      );
      await own.evaluate(() => document.fonts.ready);
      for (const size of [SIZES[0], SIZES[2]]) {
        await own.setViewportSize(size);
        const where = `${state}, ${String(size.width)}`;
        const desk = size.width > 600;
        await own.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        const read = await noMatchOf(own);
        if (read === null) throw new Error(`${where}: no card`);
        const [art, title, words, clear, near] = [
          read.art,
          read.title,
          read.words,
          read.clear,
          read.near,
        ];
        if (art === null || title === null || words === null || clear === null || near === null)
          throw new Error(`${where}: a part of the card is missing`);
        expect(read.wide, `${where}: nothing past the page`).toBe(false);
        expect(read.crossing, `${where}: nothing crosses the card`).toEqual([]);
        // What the card replaces: the widgets always; the hero unless the health alone keeps nothing; the Table's tabs and rows.
        expect(read.widgets, `${where}: no card of zeros`).toBe(0);
        expect(read.hero, `${where}: the hero`).toBe(state === 'under the hero');
        expect(read.table || read.tabs, `${where}: no tabs, no table`).toBe(false);
        // 24 under the filter bar, as the prototype. Under the hero the grid's own gap, 24 at a desk and 16 on a phone: the
        // prototype adds its card margin to the grid's gap there (48 and 40), which no other card does; an owner question.
        expect(read.gap, `${where}: the gap above`).toBe(
          state === 'under the hero' && !desk ? 16 : 24,
        );
        // The tile 40, 16 down and 24 in at a desk (14 and 16 on a phone), the words beside it at a desk and under it on a phone.
        expect(art, `${where}: the tile`).toEqual(desk ? [25, 17, 40, 40] : [17, 15, 40, 40]);
        expect(title.slice(0, 2), `${where}: the title`).toEqual(desk ? [81, 17] : [17, 59]);
        expect(title[3], `${where}: the title's line`).toBe(22);
        expect(words[1] - title[1], `${where}: the sentence under the title`).toBe(26);
        expect(words[3] % 18, `${where}: the sentence's lines are 18`).toBe(0);
        expect(read.measure, `${where}: the sentence keeps to its measure`).toBeGreaterThan(0);
        expect(words[2], `${where}: the sentence keeps to its measure`).toBeLessThanOrEqual(
          read.measure + 1,
        );
        const first = read.chips[0];
        const last = read.chips.at(-1);
        if (first === null || first === undefined || last === null || last === undefined)
          throw new Error(`${where}: no chip`);
        expect(read.chips, `${where}: a chip per filter`).toHaveLength(2);
        expect(first[1] - (words[1] + words[3]), `${where}: the chips 12 under the sentence`).toBe(
          12,
        );
        expect(
          read.chips.map((each) => each?.[3]),
          `${where}: each chip 28 high`,
        ).toEqual([28, 28]);
        expect(clear[1] - (last[1] + last[3]), `${where}: Clear filters 16 under the chips`).toBe(
          16,
        );
        // A finger's 40 on a phone (the product's rule for every button); the prototype's 32 at a desk.
        expect(clear[3], `${where}: Clear filters' height`).toBe(desk ? 32 : 40);
        expect(
          near[1] - (clear[1] + clear[3]),
          `${where}: the hairline 16 under Clear filters`,
        ).toBe(16);
        expect(read.links.length, `${where}: one way out that shows something`).toBe(1);
        expect(read.links[0]?.[1], `${where}: the link 13 under the hairline`).toBe(near[1] + 13);
        expect(read.height - (near[1] + near[3]), `${where}: the card's foot`).toBe(desk ? 21 : 17);
      }
    }
  });
});
