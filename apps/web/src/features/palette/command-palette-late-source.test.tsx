/**
 * The palette's current option while a module's source has not arrived yet (D-420, the CI failure of #1816): the projects
 * source is a chunk loaded when the palette opens, and words typed before it lands match only the core's rows. No row is
 * pinned until every running module with a source has reported for the words typed, so an item its key finds, drawn first
 * once the source lands, is the one Enter opens. The chunk is held back by mocking `projects/palette-source` with a source
 * that suspends until it is let go, then draws the real one.
 */
import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { use, useEffect, useState } from 'react';
import type { FindHit, ProjectOverview } from '@purlay/types';
import type { Api } from '../../data/api';
import { installDom } from '../../testing/dom';
import { ALICE, ME, WHEN, aSession, aSignedInApi, NO_PROFILE } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import type { PaletteSource } from '../../modules/manifest';
import type { ItemAction } from '../projects/item-actions';
import { usePaletteActions, type ActionGroup, type PaletteAsk } from '../projects/palette-actions';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { CommandPalette } from './command-palette';

installDom();

// Taken before the mock, which rewrites the imported module's exports in place.
const { default: RealSource } = await import('../projects/palette-source');
let letGo = (): void => undefined;
const arrived = new Promise<void>((resolve) => {
  letGo = resolve;
});
// Words to type from inside the palette's own tree, once the source has drawn for `after` twice: the second is the commit in
// which the palette, caught up with those words, pins a row. Typed from this child's effect, the key lands before the
// palette's own effect of that commit runs, as a key does when React flushes a commit's effects ahead of a typed key.
let typeNext: { readonly after: string; readonly words: string; seen: number } | null = null;
const Late: PaletteSource = (props) => {
  use(arrived);
  useEffect(() => {
    if (typeNext?.after !== props.query) return;
    typeNext.seen += 1;
    if (typeNext.seen < 2) return;
    const { words } = typeNext;
    typeNext = null;
    const field = document.querySelector<HTMLInputElement>('[role="combobox"]');
    if (field === null) throw new Error('no palette field');
    fireEvent.change(field, { target: { value: words } });
  });
  return <RealSource {...props} />;
};
await mock.module('../projects/palette-source', () => ({ default: Late }));

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open: ItemAction = {
  id: 'open',
  group: 'item',
  label: 'Open',
  glyph: 'check',
  shortcut: null,
  state: { on: true },
  afterClose: false,
  danger: false,
  copy: false,
  run: () => undefined,
};

const found = (ask: PaletteAsk): readonly ActionGroup[] =>
  ask.query === 'KMY-7'
    ? [
        {
          id: 'found:7',
          heading: 'Actions for KMY-7',
          weight: 0,
          found: true,
          itemIds: ['7'],
          actions: [open],
          steps: {},
          hints: { open: 'Fix the login' },
        },
      ]
    : [];

const Publisher = (): null => {
  usePaletteActions(found);
  return null;
};

const Harness = (): React.JSX.Element => {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShown(true);
        }}
      >
        open the palette
      </button>
      <Publisher />
      <CommandPalette open={shown} onOpenChange={setShown} />
    </>
  );
};

const overview: ProjectOverview = {
  // A project of the same letters as the key, which the projects source offers for `KMY-` and for `KMY-7`.
  rows: [
    { projectId: '00000000-0000-4000-8000-0000000000a2', name: 'KMY-7 hazırlık' },
  ] as unknown as ProjectOverview['rows'],
  noProjectCount: 0,
  myOpenCount: 0,
};

// What the server's find answers first: another item whose words share the letters typed (CI's "Palet seçimi-…6" for `pam-6`).
const OTHER = '00000000-0000-4000-8000-0000000000b7';
const other: FindHit = {
  id: OTHER,
  title: 'Kamyon 7 hazırlık',
  excerpt: null,
  at: WHEN,
  target: { type: 'work_item', itemId: OTHER },
  key: 'LOJ-17',
};

const api: Api = aSignedInApi({
  me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
  members: () =>
    Promise.resolve([
      { user: ME, role: 'owner', joinedAt: WHEN, profile: NO_PROFILE },
      { user: ALICE, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
    ]),
  channels: () => Promise.resolve([]),
  find: () =>
    Promise.resolve({
      groups: [{ source: 'work_items', hits: [other], more: false }],
      skipped: [],
      partial: false,
    }),
  projectOverview: () => Promise.resolve(overview),
});

/** What a screen reader gets from a row: its text without what is hidden from it. */
const spoken = (node: Element | null): string => {
  if (node === null) return '';
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent;
};

describe('a module source that has not arrived when the words are typed', () => {
  test('holds the current option until it reports, so the item a key finds is the one Enter opens', async () => {
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          <Harness />
        </WorkspaceScopeProvider>
      </SessionGate>,
      { api, path: '/w/acme/projects' },
    );
    await settle();
    await person().click(view.getByRole('button', { name: 'open the palette' }));
    await settle();
    const input = view.getByRole('combobox');
    const options = (): string[] => view.queryAllByRole('option').map(spoken);
    const selected = (): string =>
      spoken(document.getElementById(input.getAttribute('aria-activedescendant') ?? ''));

    await person().type(input, 'KMY-7');
    // The find answers while the source is still on its way: its row is first and current, but not pinned ahead of the source.
    expect(await view.findByRole('option', { name: /Kamyon 7 hazırlık/ })).toBeDefined();
    await settle();
    expect(selected()).toBe('Kamyon 7 hazırlık');

    letGo();
    await settle();
    expect(options()[0]).toBe('OpenFix the login');
    expect(options()).toContain('Kamyon 7 hazırlık');
    expect(selected()).toBe('OpenFix the login');
  });

  test('a row pinned for the words before is not the current option once a key has changed them', async () => {
    letGo();
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          <Harness />
        </WorkspaceScopeProvider>
      </SessionGate>,
      { api, path: '/w/acme/projects' },
    );
    await settle();
    await person().click(view.getByRole('button', { name: 'open the palette' }));
    await settle();
    const input = view.getByRole('combobox');
    const selected = (): string =>
      spoken(document.getElementById(input.getAttribute('aria-activedescendant') ?? ''));

    typeNext = { after: 'KMY-', words: 'KMY-7', seen: 0 };
    fireEvent.change(input, { target: { value: 'KMY-' } });
    await settle();
    expect(typeNext).toBeNull();
    expect((input as HTMLInputElement).value).toBe('KMY-7');
    // The project of the same letters was pinned for `KMY-` a moment after the 7 was typed: the item the key names leads.
    expect(view.queryAllByRole('option').map(spoken)).toContain('KMY-7 hazırlık');
    expect(selected()).toBe('OpenFix the login');
  });
});
