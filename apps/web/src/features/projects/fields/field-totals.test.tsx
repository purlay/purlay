/**
 * The List's bottom row under a project's fields (D-457, F8): a currency summed where the view says nothing, every field's menu of
 * the calculations its kind makes, the choice the view's state in the address, and the number following the items as they change.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { person } from '../../../testing/user';
import type { FootCellAttributes } from '../../../ui/windowed-rows';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { CalcCell } from '../views/calc-cell';
import { calcColumnsOf } from '../views/calc-columns';
import { numberShown } from './field-text';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const AMOUNT: ProjectField = {
  id: id(960),
  name: 'Bedel',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 2 },
};
const SCORE: ProjectField = {
  id: id(961),
  name: 'Puan',
  kind: 'number',
  number: { style: 'plain', decimals: 1 },
};
const PHASE: ProjectField = {
  id: id(950),
  name: 'Evre',
  kind: 'select',
  options: [{ id: id(951), name: 'Teklif', tone: 'blue' }],
};
const FIELDS = [AMOUNT, SCORE, PHASE];

/** Kira sözleşmesi and Raf montajı hold amounts and scores; the Hazırlık stage holds an amount too, which counts nothing. */
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(3)
    ? { ...each, values: { '0': 1_250.5, '1': 4, '2': 0 } }
    : each.id === id(6)
      ? { ...each, values: { '0': 749.5, '1': 2.5 } }
      : each.id === id(2)
        ? { ...each, values: { '0': 1_000_000 } }
        : each,
);

/** The snapshot the server answers, which a test changes as another person would (`World.elsewhere` reads it again). */
const serving = (
  first: readonly SnapshotItem[] = HELD,
): {
  readonly set: (next: readonly SnapshotItem[]) => void;
  readonly over: Partial<Api>;
} => {
  let items = first;
  return {
    set: (next): void => {
      items = next;
    },
    over: {
      projectSnapshot: (): Promise<ProjectSnapshot> =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: [...items],
          links: [],
          linkedItems: [],
          fields: [...FIELDS],
        }),
    },
  };
};

const totalOf = (world: World, field: ProjectField): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-list-totals] [data-total="f:${field.id}"]`));
const buttonOf = (world: World, field: ProjectField): HTMLElement =>
  within(totalOf(world, field)).getByRole('button');
const amount = (value: number): string =>
  numberShown(value, { style: 'currency', currency: 'TRY', decimals: 2 }, 'en');

describe('the List’s bottom row under its fields (F8)', () => {
  test('a currency is summed where the view says nothing, over the work shown; every other field says nothing', async () => {
    const world = await open({ over: serving().over });
    // 1 250,50 + 749,50, the stage's million counting nothing, as the row's other totals.
    expect(totalOf(world, AMOUNT).textContent).toBe(`Sum${amount(2_000)}`);
    expect(buttonOf(world, AMOUNT).getAttribute('aria-label')).toBe(`Bedel: Sum ${amount(2_000)}`);
    // The others are empty at rest, their hint for the pointer and the keys alone, and named for a screen reader.
    expect(buttonOf(world, SCORE).getAttribute('aria-label')).toBe('Puan: None');
    expect(within(buttonOf(world, SCORE)).getByText('Calculate').getAttribute('aria-hidden')).toBe(
      'true',
    );
    // Reached by the keys, as every cell of the row.
    expect(buttonOf(world, AMOUNT).hasAttribute('data-foot-cell')).toBe(true);
    await leave(world);
  });

  test('a number’s menu offers its four and none; a choice is the view’s, in the address, and said', async () => {
    const world = await open({ over: serving().over });
    await person().click(buttonOf(world, SCORE));
    const menu = await world.view.findByRole('menu', { name: 'Calculate Puan' });
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((each) => each.textContent),
      // Each with its number at its end: the two scores held, 4 and 2.5.
    ).toEqual(['None', 'Sum6.5', 'Average3.3', 'Min2.5', 'Max4.0']);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Average' }));
    await settle();
    expect(decodeURIComponent(world.here())).toContain(`calc=f:${SCORE.id}.average`);
    expect(totalOf(world, SCORE).textContent).toBe('Average3.3');
    expect(world.view.getByText('Puan: Average')).toBeDefined();

    // The least, then the greatest.
    await person().click(buttonOf(world, SCORE));
    await person().click(
      within(await world.view.findByRole('menu')).getByRole('menuitemradio', { name: 'Min' }),
    );
    await settle();
    expect(totalOf(world, SCORE).textContent).toBe('Min2.5');

    // The currency's sum turned off is kept as none; set back to its sum, the view keeps nothing for it.
    await person().click(buttonOf(world, AMOUNT));
    const amountMenu = await world.view.findByRole('menu', { name: 'Calculate Bedel' });
    expect(
      within(amountMenu).getByRole('menuitemradio', { name: 'Sum' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(within(amountMenu).getByRole('menuitemradio', { name: 'None' }));
    await settle();
    expect(decodeURIComponent(world.here())).toContain(`f:${AMOUNT.id}.none`);
    expect(buttonOf(world, AMOUNT).getAttribute('aria-label')).toBe('Bedel: None');
    await person().click(buttonOf(world, AMOUNT));
    await person().click(
      within(await world.view.findByRole('menu')).getByRole('menuitemradio', { name: 'Sum' }),
    );
    await settle();
    expect(decodeURIComponent(world.here())).not.toContain(`f:${AMOUNT.id}`);
    await leave(world);
  });

  test('every other kind counts the filled or the empty; an average of nothing is a dash heard as no value', async () => {
    const world = await open({
      over: serving(ITEMS).over,
      path: `?calc=f:${SCORE.id}.average`,
    });
    expect(totalOf(world, SCORE).textContent).toBe('Average–no value');
    await person().click(buttonOf(world, PHASE));
    const menu = await world.view.findByRole('menu', { name: 'Calculate Evre' });
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((each) => each.textContent),
    ).toEqual(['None', 'Filled0', 'Empty4']);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Empty' }));
    await settle();
    // Four items of work, none holding an option.
    expect(totalOf(world, PHASE).textContent).toBe('Empty4');
    await leave(world);
  });

  test('follows the search: the sum is over the rows it leaves, and whole again when it is cleared', async () => {
    const world = await open({ over: serving().over });
    const search = within(world.main()).getByRole('searchbox', { name: 'Search items' });
    await person().type(search, 'Raf');
    await settle();
    // Raf montajı alone is left: its 749,50.
    expect(totalOf(world, AMOUNT).textContent).toBe(`Sum${amount(749.5)}`);
    await person().clear(search);
    await settle();
    expect(totalOf(world, AMOUNT).textContent).toBe(`Sum${amount(2_000)}`);
    await leave(world);
  });

  test('follows the items as another person changes them', async () => {
    const server = serving();
    const world = await open({ over: server.over, path: `?calc=f:${PHASE.id}.filled` });
    expect(totalOf(world, PHASE).textContent).toBe('Filled1');
    server.set(
      HELD.map((each) =>
        each.id === id(6) ? { ...each, values: { ...each.values, '0': 10, '2': 0 } } : each,
      ),
    );
    await world.elsewhere((items) => items);
    expect(totalOf(world, AMOUNT).textContent).toBe(`Sum${amount(1_260.5)}`);
    expect(totalOf(world, PHASE).textContent).toBe('Filled2');
    await leave(world);
  });
});

describe('a field’s cell of the bottom row where the view cannot be changed (F8)', () => {
  const cell: FootCellAttributes = {
    tabIndex: -1,
    'data-foot-cell': 'x',
    onFocus: () => undefined,
  };

  test('says its summary in words, with no menu; nothing where it says nothing', async () => {
    const columns = calcColumnsOf(
      [`f:${AMOUNT.id}`, `f:${SCORE.id}`],
      {
        fields: new Map([
          [`f:${AMOUNT.id}`, { field: AMOUNT, place: 0 }],
          [`f:${SCORE.id}`, { field: SCORE, place: 1 }],
        ]),
        labels: [],
      },
      undefined,
    );
    const foot = {
      columns: new Map(columns.map((column) => [column.key, column])),
      summaries: new Map([[`f:${AMOUNT.id}`, { calc: 'max' as const, value: 5 }]]),
      calcs: undefined,
      calcsBy: undefined,
      shownWork: (): readonly SnapshotItem[] => [],
    };
    const [amountColumn, scoreColumn] = columns.map((column) => must(column));
    const drawn = render(
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: ['en'],
          load: () => Promise.resolve(en),
          target: { setAttribute: () => undefined },
        }}
      >
        <div role="row">
          <CalcCell
            column={must(amountColumn)}
            colIndex={3}
            foot={foot}
            own={undefined}
            cell={cell}
          />
          <CalcCell
            column={must(scoreColumn)}
            colIndex={4}
            foot={foot}
            own={undefined}
            cell={cell}
          />
        </div>
      </I18nProvider>,
    );
    const [amountCell, scoreCell] = await drawn.findAllByRole('gridcell');
    expect(amountCell?.textContent).toBe(`Max${amount(5)}`);
    expect(drawn.queryByRole('button')).toBeNull();
    expect(scoreCell?.textContent).toBe('');
    drawn.unmount();
  });
});
