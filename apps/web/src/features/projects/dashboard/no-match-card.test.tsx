/**
 * The card a filter that keeps nothing draws: the sentence that says why, a chip per filter that takes that filter away,
 * Clear filters, and the nearest wider results.
 */
import { describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { NoMatchCard } from './no-match-card';
import type { DashboardFilters } from './model';
import type { NoMatch, NoMatchFilter } from './no-match';

installDom();

const AYSE = 'Ayşe Kaya';

const draw = async (
  noMatch: NoMatch,
  filters: DashboardFilters,
  where: 'dashboard' | 'table' = 'dashboard',
  leadName: (lead: string) => string | null = () => AYSE,
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly removed: NoMatchFilter[];
  readonly cleared: () => number;
}> => {
  const removed: NoMatchFilter[] = [];
  let clears = 0;
  const view = await renderApp(
    <NoMatchCard
      noMatch={noMatch}
      where={where}
      filters={filters}
      leadName={leadName}
      onRemove={(filter) => removed.push(filter)}
      onClear={() => {
        clears += 1;
      }}
    />,
  );
  return { view, removed, cleared: () => clears };
};

describe('the no-match card', () => {
  test('a lead who leads nothing is named, each chip takes its own filter away, and Clear filters takes them all', async () => {
    const { view, removed, cleared } = await draw(
      { place: 'whole', why: { kind: 'leadsNone', lead: 'u1' }, closest: [] },
      { lead: 'u1', type: 'Custom type', health: 'late' },
    );
    expect(view.getByText(/Ayşe Kaya leads no project\./)).toBeTruthy();
    expect(view.getByText(/The dashboard shows nothing/)).toBeTruthy();
    const user = person();
    await user.click(view.getByRole('button', { name: 'Remove the Lead filter' }));
    await user.click(view.getByRole('button', { name: 'Remove the Type filter' }));
    await user.click(view.getByRole('button', { name: 'Show every health' }));
    expect(removed).toEqual(['lead', 'type', 'health']);
    await user.click(view.getByRole('button', { name: 'Clear filters' }));
    expect(cleared()).toBe(1);
  });

  test('on the table the last sentence says the table is empty, and a lead nobody knows gets the plain sentence and a former-lead chip', async () => {
    const { view } = await draw(
      { place: 'whole', why: { kind: 'leadsNone', lead: 'gone' }, closest: [] },
      { lead: 'gone', type: null, health: null },
      'table',
      () => null,
    );
    expect(
      view.getByText(/The table is empty rather than showing the wrong projects\./),
    ).toBeTruthy();
    expect(view.getByText(/Nothing is hidden by mistake/)).toBeTruthy();
    expect(view.queryByText(/leads no project/)).toBeNull();
    const chip = view
      .getByRole('button', { name: 'Remove the Lead filter' })
      .closest('[data-d~="fchip"]');
    expect(chip?.textContent).toContain('Former');
  });

  test('the nearest wider results are one press away, each taking its filter away', async () => {
    const { view, removed } = await draw(
      {
        place: 'underHero',
        why: { kind: 'leadHealth', lead: 'u1', count: 3, health: 'late' },
        closest: [
          { filter: 'health', count: 3 },
          { filter: 'lead', count: 1 },
          { filter: 'type', count: 2 },
        ],
      },
      { lead: 'u1', type: null, health: 'late' },
    );
    expect(view.getByText(/Ayşe Kaya leads 3 active projects; none is late\./)).toBeTruthy();
    const near = view.container.querySelector<HTMLElement>('[data-d="near"]');
    if (near === null) throw new Error('no closest row');
    const user = person();
    await user.click(within(near).getByRole('button', { name: 'Every health: 3 projects' }));
    await user.click(within(near).getByRole('button', { name: 'Without Lead: 1 project' }));
    await user.click(within(near).getByRole('button', { name: 'Without Type: 2 projects' }));
    expect(removed).toEqual(['health', 'lead', 'type']);
  });
});
