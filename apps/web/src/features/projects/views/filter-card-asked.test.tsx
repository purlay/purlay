/**
 * The filter card opened from outside it (D-542, #2273): asked for on a condition, as a column's head asks, it opens under Filter with
 * that condition's values open, and gives the focus back to what asked. And a filter changed by something else while it is open.
 */
import { describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { act, render, within } from '@testing-library/react';
import type { ItemFilter } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import { TooltipProvider } from '../../../ui/tooltip';
import { person } from '../../../testing/user';
import { valueButton } from '../testing/filter-card';
import { PROJECT } from '../testing/project-world';
import type { ClauseKey } from './filter-draft';
import { FilterButton, type AskedCondition } from './filter-menu';

installDom();

const DOING = PROJECT.statuses[1];
if (DOING === undefined) throw new Error('no second status');

const Screen = ({
  start,
  on,
}: {
  readonly start: ItemFilter;
  readonly on: ClauseKey;
}): React.JSX.Element => {
  const [filter, setFilter] = useState(start);
  const [asked, ask] = useState<AskedCondition | null>(null);
  return (
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <TooltipProvider>
        <button
          type="button"
          onClick={(event) => {
            ask({ on, from: event.currentTarget });
          }}
        >
          Head
        </button>
        <button
          type="button"
          data-testid="elsewhere"
          onClick={() => {
            setFilter({ priorities: ['high'] });
          }}
        />
        <output data-testid="filter">{JSON.stringify(filter)}</output>
        <FilterButton
          filter={{
            only: null,
            filter,
            change: (patch) => {
              if (patch.filter !== undefined) setFilter(patch.filter);
            },
            overdueCount: 0,
            blockedCount: 0,
            choices: {
              statuses: PROJECT.statuses,
              types: [],
              people: [],
              labels: [],
              fields: [],
              orphans: false,
            },
            shownCount: 1,
            totalCount: 1,
            asked,
            ask,
          }}
        />
      </TooltipProvider>
    </I18nProvider>
  );
};

const EITHER: ItemFilter = { any: [{ statuses: [DOING.id] }, { priorities: ['high'] }] };

describe('the filter card asked for on a condition', () => {
  test('opens with a new condition’s values open; closed, the focus is back on what asked', async () => {
    const view = render(<Screen start={{ statuses: [DOING.id] }} on="priorities" />);
    const head = await view.findByRole('button', { name: 'Head' });
    await person().click(head);
    const values = await view.findByRole('dialog', { name: 'Priority' });
    expectFocusOn(within(values).getAllByRole('checkbox')[0] ?? null);
    await person().click(within(values).getByRole('checkbox', { name: 'High' }));
    expect(view.getByTestId('filter').textContent).toBe(
      JSON.stringify({ statuses: [DOING.id], priorities: ['high'] }),
    );
    await person().keyboard('{Escape}');
    expectFocusOn(valueButton(view.getByRole('dialog', { name: 'Filter' }), 'Priority'));
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expectFocusOn(head);
    view.unmount();
  });

  test('beside “or” groups the condition holds in every one', async () => {
    const view = render(<Screen start={EITHER} on="priorities" />);
    await person().click(await view.findByRole('button', { name: 'Head' }));
    const values = await view.findByRole('dialog', { name: 'Priority' });
    await person().click(within(values).getByRole('checkbox', { name: 'Low' }));
    expect(JSON.parse(view.getByTestId('filter').textContent)).toEqual({
      ...EITHER,
      priorities: ['low'],
    });
    expect(
      within(view.getByRole('group', { name: 'In every group', hidden: true })).getAllByRole(
        'button',
        { name: /^Priority: Low$/, hidden: true },
      ),
    ).toHaveLength(1);
    view.unmount();
  });

  test('a filter changed by something else while the card is open is drawn anew', async () => {
    const view = render(<Screen start={{}} on="statuses" />);
    await person().click(await view.findByRole('button', { name: 'Head' }));
    await view.findByRole('dialog', { name: 'Status' });
    act(() => {
      view.getByTestId('elsewhere').click();
    });
    const card = view.getByRole('dialog', { name: 'Filter' });
    expect(valueButton(card, 'Priority').textContent).toBe('High');
    expect(within(card).queryByRole('button', { name: /^Status: / })).toBeNull();
    view.unmount();
  });
});
