/**
 * The List view as a keyboard walks it: one row in the Tab order, ↑ and ↓ to the next row and back, Home and End to the ends,
 * never past either. The app draws it today with the one item a link opened (`opened-item.tsx`), where a walk has nowhere to
 * go; the view is a pluggable one that takes any number of items (`item-views.ts`), so its walk is held here, with several.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { WorkItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import ListView from './list-view';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const anItem = (n: number, title: string): WorkItem => ({
  id: `0199155c-${(0x7100 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`,
  rank: null,
  title,
  body: '',
  state: 'open',
  assigneeId: null,
  createdBy: IDS.alice,
  createdAt: '2026-09-09T11:00:00.000Z',
  updatedAt: '2026-09-09T11:00:00.000Z',
  updatedBy: IDS.alice,
  projectId: null,
  typeId: null,
  statusId: null,
  parentId: null,
  number: null,
  priority: 'none',
  commentCount: 0,
  depth: 1,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
});

const TITLES = ['Çorum teklifi', 'İzmir sevkiyatı', 'Şile kurulumu', 'Ağrı denetimi'];

const draw = async (): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <ListView
          items={TITLES.map((title, at) => anItem(at + 1, title))}
          members={[]}
          canDelete={() => true}
          arrival={() => ({})}
          label="Items"
          scope="all"
          heading={{ current: null }}
        />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi({}) },
  );
  await settle();
  return view;
};

/** The title of the row that has focus, read from its name. */
const focusedRow = (): string | undefined =>
  TITLES.find((title) => document.activeElement?.getAttribute('aria-label')?.startsWith(title));

describe('the List walked by the keyboard', () => {
  test('one row is in the Tab order, and the arrows, Home and End move between the rows, never past the ends', async () => {
    const view = await draw();
    const rows = [...view.getByRole('list', { name: 'Items' }).querySelectorAll('[data-item-row]')];
    expect(rows.map((row) => row.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);

    const keys = person();
    await keys.tab();
    expect(focusedRow()).toBe('Çorum teklifi');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('İzmir sevkiyatı');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('Şile kurulumu');
    await keys.keyboard('{ArrowUp}');
    expect(focusedRow()).toBe('İzmir sevkiyatı');
    await keys.keyboard('{End}');
    expect(focusedRow()).toBe('Ağrı denetimi');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('Ağrı denetimi');
    await keys.keyboard('{Home}');
    expect(focusedRow()).toBe('Çorum teklifi');
    await keys.keyboard('{ArrowUp}');
    expect(focusedRow()).toBe('Çorum teklifi');
    view.unmount();
  });
});
