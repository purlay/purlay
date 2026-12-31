/**
 * A card's priority set from the Board (#2209), apart from the Board: one asked for the priority it holds already sends nothing
 * and settles back, the Board's own drop never asking it (a card let go on its own column is settled before).
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { ITEMS, PROJECT, id, must, settle } from '../testing/project-world';
import { usePriorityMove, type PriorityMove } from './priority-move';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { viewSlot } from './view-handle';

installDom();

const KIRA = must(ITEMS.find((each) => each.id === id(3)));

const WORK: ProjectWork = {
  project: PROJECT,
  items: ITEMS,
  members: [],
  rights: { edit: true, containers: true },
  today: '2026-12-03',
  notes: new Map(),
  movingBack: new Set(),
  noProject: false,
  changes: {
    change: () => new Promise(() => undefined),
    changeMany: () => new Promise(() => undefined),
    write: () => new Promise(() => undefined),
  },
  blockedBy: new Map(),
  blocks: new Map(),
  links: [],
  linkedItems: [],
  labels: [],
  fields: [],
};

describe('a priority asked of a card', () => {
  test('the one it holds already sends nothing and ends refused, so the card settles back', async () => {
    const changed: unknown[] = [];
    const actions: WorkActions = {
      open: () => undefined,
      openLinked: () => undefined,
      finishAnyway: () => undefined,
      change: (...asked) => {
        changed.push(asked);
      },
      movedBack: () => undefined,
      noteRefused: () => undefined,
      dismissNote: () => undefined,
      keepNotes: () => undefined,
      view: viewSlot(),
    };
    const held: { move: PriorityMove | null } = { move: null };
    const Asker = (): null => {
      held.move = usePriorityMove(WORK, actions);
      return null;
    };
    await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <Asker />
        </WorkspaceScopeProvider>
      </SessionGate>,
      { api: aSignedInApi() },
    );
    await settle();
    const ends: ChangeEnd[] = [];
    must(held.move)(KIRA, 'high', (end) => ends.push(end));
    expect(ends).toEqual(['refused']);
    expect(changed).toEqual([]);
  });
});
