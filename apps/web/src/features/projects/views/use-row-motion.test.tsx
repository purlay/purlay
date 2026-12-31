/** The wash of a row a person just made: over the row's ground, and over the pinned cells that paint theirs again (#3048). */
import { describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { useNewRowTint } from './use-row-motion';

installDom();

const ME = 'me';
const made = (id: string): SnapshotItem => ({ id, createdBy: ME }) as SnapshotItem;

/** A row of a List with its box and Item pinned or not, and what was asked to fade on it. */
const washedIn = (pinned: boolean): readonly string[] => {
  const table = document.createElement('div');
  if (pinned) table.setAttribute('data-pinned', '');
  const row = document.createElement('div');
  const ground = document.createElement('span');
  ground.setAttribute('data-row-ground', 'pinned');
  row.append(ground);
  table.append(row);
  const washed: string[] = [];
  for (const [name, element] of [
    ['row', row],
    ['ground', ground],
  ] as const)
    element.animate = ((_frames: Keyframe[], options: KeyframeAnimationOptions) => {
      washed.push(`${name}${options.pseudoElement ?? ''}`);
    }) as HTMLElement['animate'];
  const inner = { current: new Map([['new', row]]) };
  const view = renderHook(
    ({ items }) => {
      useNewRowTint(items, inner, ME, false);
    },
    { initialProps: { items: [made('old')] } },
  );
  view.rerender({ items: [made('old'), made('new')] });
  view.unmount();
  return washed;
};

describe('a row just made', () => {
  test('is washed once, over its own ground', () => {
    expect(washedIn(false)).toEqual(['row::after']);
  });

  test('is washed over its pinned cells too, where they paint the row’s surface again', () => {
    expect(washedIn(true)).toEqual(['row::after', 'ground::before']);
  });
});
