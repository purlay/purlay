/**
 * A calculation that does not fit (D-542), end to end: a group's head lets the ones past its room fall away whole, the last
 * first, and a column at its least width lets its foot's number fall away whole. No amount is ever cut and read as another
 * number; the row and the cell still say it.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ProjectField } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' }, locale: 'tr-TR' });

/** A group's name as long as a person makes one. */
const SUPPLIER = 'Çekmeköy Soğuk Hava Deposu Tedarikçisi';
/** A field's name near the longest one may be. */
const BUDGET = 'Gerçekleşen Harcama Öncesi Onaylı Bütçe';
/** What a row or a cell says of the budget's sum. */
const SUM_SAID = `${BUDGET}(: Toplam)? ₺598\\.000`;

interface Depot {
  readonly made: MadeProject;
  readonly name: string;
  /** The column keys of its two fields. */
  readonly budget: string;
  readonly supplier: string;
}

/** A project of two items under one supplier, with a budget that sums to ₺598.000. */
const depot = async (owner: ApiClient, tenant: Tenant): Promise<Depot> => {
  const name = uniqueName('Soğuk depo');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.dogancan,
  });
  const base = `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}`;
  const add = async (body: object): Promise<ProjectField> =>
    await owner.post<ProjectField>(`${base}/fields`, { id: messageId(wallClock()), ...body });
  const supplier = await add({
    name: 'Tedarikçi',
    kind: 'select',
    options: [{ id: messageId(wallClock()), name: SUPPLIER, tone: 'blue' }],
  });
  const budget = await add({
    name: BUDGET,
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 0 },
  });
  if (supplier.kind !== 'select') throw new Error('not a select field');
  for (const [title, amount] of [
    ['Raf sistemi kurulumu', 480_000],
    ['Işıklandırma keşfi', 118_000],
  ] as const) {
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, title, {
      dueOn: '2027-01-08',
      priority: 'urgent',
    });
    await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`, {
      estimateMinutes: 2400,
      fieldValues: { [supplier.id]: supplier.options[0]?.id, [budget.id]: amount },
    });
  }
  return { made, name, budget: `f:${budget.id}`, supplier: `f:${supplier.id}` };
};

interface HeadCalcsSeen {
  /** The drawn ones' places among all of the head's calculations. */
  readonly drawn: readonly number[];
  readonly cut: readonly string[];
  /** Whether the first one's amount has room beside today's words, by the widths as laid out. */
  readonly firstFits: boolean;
  /** How wide the first one's column name is drawn, and whether it is cut. */
  readonly nameWidth: number;
  readonly nameCut: boolean;
  readonly wordsCut: boolean;
  readonly nameLeft: number;
  readonly frameLeft: number;
  /**
   * Whether the head is as wide as the List is now. It is told the width by script (`useMeasuredFrame`), in the frame drawn
   * after a resize; until then what it draws is the width before.
   */
  readonly followed: boolean;
}

/** What one head draws of its calculations, against the box that clips them and the frame they are seen through. */
const seen = async (head: Locator): Promise<HeadCalcsSeen> =>
  await head.evaluate((row) => {
    const frame = row.closest('.contain-strict');
    const calcs = [...row.querySelectorAll<HTMLElement>('[data-head-calc]')];
    const [name, amount] = [...(calcs[0]?.children ?? [])];
    const box = row.querySelector('[data-head-calcs]');
    const cell = row.querySelector('[data-head-band]');
    const list = row.closest('[data-list-frame]');
    if (!cell || !list) throw new Error('the head stands in no List');
    if (!(frame instanceof HTMLElement) || !box || !calcs[0] || !name || !amount)
      throw new Error('the head draws no calculation');
    const clip = box.getBoundingClientRect();
    const view = frame.getBoundingClientRect();
    // Clear of the fade over the columns cut at the right edge, which would take an amount's last figures.
    const fade = frame.parentElement?.querySelector('[data-edge-cue="more"]');
    if (!fade) throw new Error('the List draws no edge');
    const right = Math.min(clip.right, fade.getBoundingClientRect().left);
    const drawn = calcs.flatMap((calc, at) =>
      calc.getBoundingClientRect().top < clip.bottom - 1 ? [at] : [],
    );
    const cut = drawn.flatMap((at) => {
      const calc = calcs[at];
      if (calc === undefined) return [];
      const own = calc.getBoundingClientRect();
      const whole =
        own.left >= view.left - 0.5 &&
        own.right <= right + 0.5 &&
        own.bottom <= clip.bottom + 0.5 &&
        calc.scrollWidth <= calc.clientWidth + 1;
      return whole ? [] : [calc.textContent];
    });
    const words = box.previousElementSibling;
    // The least the first asks for is its gap and its amount.
    const gap = name.getBoundingClientRect().left - calcs[0].getBoundingClientRect().left;
    const least = gap + amount.getBoundingClientRect().width;
    return {
      drawn,
      cut,
      firstFits: least <= right - clip.left,
      nameWidth: name.getBoundingClientRect().width,
      nameCut: name.scrollWidth > name.clientWidth,
      wordsCut: words !== null && words.scrollWidth > words.clientWidth + 1,
      nameLeft: row.querySelector('[data-group-pill]')?.getBoundingClientRect().left ?? Number.NaN,
      frameLeft: view.left,
      followed: Math.abs(cell.getBoundingClientRect().width - list.clientWidth) < 1,
    };
  });

/** From where every calculation fits down to where not even the first amount does, in steps smaller than a name. */
const WIDTHS = [1920, 1440, ...Array.from({ length: 24 }, (_, step) => 1320 - step * 24)];

const headOf = (page: Page): Locator =>
  page.getByRole('main').locator('[data-group-row]', { hasText: SUPPLIER });

test('a group’s calculations fall away whole, the last first, the first one only once its amount has no room', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone’s List has no columns');
  const { made, name, budget, supplier } = await depot(api('dogancan'), tenant);
  await signIn();
  const columns = [
    budget,
    supplier,
    'assignee',
    'due',
    'priority',
    'estimate',
    'labels',
    'status',
    'start',
    'createdBy',
  ];
  const calcs = [
    'assignee.empty',
    'due.filled',
    'estimate.average',
    'priority.filled',
    'labels.empty',
  ];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    `${made.path}?cols=${columns.join(',')}&group=${supplier}&calc=${calcs.join(',')}`,
  );
  await projectReady(page, name);

  // Step by step, as a person draws a window narrower: what fits at one width is not the same on every machine, the rule is.
  const met = { every: false, some: false, nameGivesWay: false, none: false };
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const head = headOf(page);
    // Six calculations in the columns' own order: the field's sum, chosen by no one, and the five asked for.
    await expect(head.locator('[data-head-calc]')).toHaveCount(6);
    await expect
      .poll(
        async () => {
          const { followed, cut } = await seen(head);
          return { followed, cut };
        },
        { message: `the List's width, and nothing cut, at ${String(width)}` },
      )
      .toEqual({ followed: true, cut: [] });
    const at = await seen(head);
    const where = `at ${String(width)}`;
    expect(at.drawn, `the last fall away first ${where}`).toEqual(at.drawn.map((_, i) => i));
    expect(at.drawn.includes(0), `the first is drawn while its amount fits ${where}`).toBe(
      at.firstFits,
    );
    // Its name gives way below its 128 only where nothing else is drawn that could have.
    if (at.firstFits && at.nameWidth < 127) expect(at.drawn, where).toEqual([0]);
    met.every ||= at.drawn.length === 6;
    met.some ||= at.drawn.length > 1 && at.drawn.length < 6;
    met.nameGivesWay ||= at.firstFits && at.nameWidth < 127;
    met.none ||= at.drawn.length === 0;
    if (at.firstFits) {
      expect(at.wordsCut, `today’s words keep their place ${where}`).toBe(false);
      expect(at.nameCut, `the long name is cut, never its amount ${where}`).toBe(true);
    }
    // What is not drawn is still said.
    await expect(head).toHaveAccessibleName(new RegExp(`${SUM_SAID}.*Tahmin Ortalama 40 sa`));
    await expect(head.locator('[data-head-calc]').first()).toHaveText(`${BUDGET} ₺598.000`);

    // Scrolled sideways under the pinned columns, the head stays where it was.
    await page
      .getByRole('main')
      .locator('.contain-strict:has([role="treegrid"]), [role="treegrid"].contain-strict')
      .first()
      .evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
    const scrolled = await seen(head);
    expect(scrolled.cut).toEqual([]);
    expect(scrolled.drawn).toEqual(at.drawn);
    expect(scrolled.nameLeft).toBeGreaterThanOrEqual(scrolled.frameLeft);
  }
  expect(met, 'the widths pass through every case').toEqual({
    every: true,
    some: true,
    nameGivesWay: true,
    none: true,
  });
});

test('a column at its least width draws “…” for a foot’s amount it cannot draw whole @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone’s List has no columns');
  const { made, name, budget } = await depot(api('dogancan'), tenant);
  await signIn();
  await page.setViewportSize({ width: 1180, height: 700 });
  // A width below the least one is drawn at the least one.
  await page.goto(`${made.path}?cols=${budget},assignee,due&w=${budget}.1`);
  await projectReady(page, name);
  const foot = page.getByRole('main').locator(`[data-list-totals] [data-total="${budget}"] button`);
  await expect(foot).toHaveAccessibleName(new RegExp(SUM_SAID));
  // The amount is one box that the line's ellipsis takes out whole, as something stands before it; no script measures it.
  const drawn = await foot.evaluate((button) => {
    const amount = [...button.querySelectorAll('span')].find(
      (span) =>
        span.textContent === '₺598.000' && getComputedStyle(span).display === 'inline-block',
    );
    const words = amount?.parentElement;
    const line = words?.parentElement;
    if (amount === undefined || !words || !line) throw new Error('the foot says no amount');
    return {
      onItsLine: words.getBoundingClientRect().top < line.getBoundingClientRect().bottom - 1,
      tooNarrow: words.scrollWidth > words.clientWidth,
      ellipsis: getComputedStyle(words).textOverflow,
      before: getComputedStyle(words, '::before').display,
    };
  });
  expect(drawn).toEqual({
    onItsLine: true,
    tooNarrow: true,
    ellipsis: 'ellipsis',
    before: 'inline-block',
  });
});

test('a column at its least width draws “…” for a row’s amount it cannot draw whole, the cell still naming it @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone’s List has no columns');
  const { made, name, budget } = await depot(api('dogancan'), tenant);
  await signIn();
  await page.setViewportSize({ width: 1180, height: 900 });
  await page.goto(`${made.path}?cols=${budget},assignee,due&w=${budget}.1`);
  await projectReady(page, name);
  const cell = page.getByRole('main').locator(`[data-item-id] [data-cell="${budget}"]`).first();
  await expect(cell).toContainText('₺480.000');
  const drawn = await cell.evaluate((host) => {
    const amount = [...host.querySelectorAll('span')].find(
      (span) =>
        span.textContent === '₺480.000' && getComputedStyle(span).display === 'inline-block',
    );
    const words = amount?.parentElement;
    if (amount === undefined || !words) throw new Error('the amount is not one box');
    return {
      tooNarrow: words.scrollWidth > words.clientWidth,
      ellipsis: getComputedStyle(words).textOverflow,
      before: getComputedStyle(words, '::before').display,
    };
  });
  expect(drawn).toEqual({ tooNarrow: true, ellipsis: 'ellipsis', before: 'inline-block' });
});
