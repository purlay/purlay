/**
 * How the List's rows move from where they were measured, by which line (D-542), and the wash of a row a person just made: over
 * the row's ground, and over the pinned cells that paint theirs again (#3048).
 */
import { describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { MANUAL_ORDER, type SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import type { WorkView } from './project-views';
import type { Line } from './tree-lines';
import { useNewRowTint, useRowMotion, type RowMotion } from './use-row-motion';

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

describe('the rows of the List as they move', () => {
  type Shown = Pick<WorkView, 'grouping' | 'subgrouping' | 'sort'>;
  const ONE_LEVEL: Shown = { grouping: 'status', sort: MANUAL_ORDER };

  /** A List of one line, its box at `top`, and the moves asked of it. */
  const aList = (): {
    readonly motion: () => RowMotion;
    readonly moves: string[];
    /** Where the box stands from now on, by each reading of it; the last stays. */
    readonly places: (...tops: number[]) => void;
    readonly draw: (shown?: Shown) => void;
  } => {
    let tops = [100];
    const moves: string[] = [];
    const box = document.createElement('div');
    document.body.append(box);
    box.getBoundingClientRect = (): DOMRect =>
      new DOMRect(0, (tops.length > 1 ? tops.shift() : tops[0]) ?? 0, 10, 10);
    box.animate = ((frames: Keyframe[]) => {
      moves.push(String(frames[0]?.['transform']));
      return { cancel: (): void => undefined };
    }) as unknown as HTMLElement['animate'];
    const view = renderHook(
      ({ shown }) => {
        const motion = useRowMotion(shown, false);
        // The List draws other lines each time.
        motion.rowsNow.current = [{} as Line];
        return motion;
      },
      { initialProps: { shown: ONE_LEVEL } },
    );
    view.result.current.innerBox('one')(box);
    return {
      motion: () => view.result.current,
      moves,
      places: (...next): void => {
        tops = next;
      },
      draw: (shown = ONE_LEVEL): void => {
        view.rerender({ shown });
      },
    };
  };

  test('play from where they were measured once the rows drawn change', () => {
    const list = aList();
    list.motion().measure();
    list.places(140);
    list.draw();
    expect(list.moves).toEqual(['translate(0px, -40px)']);
  });

  test('stay where they are when what was measured for is let go, or their line has left', () => {
    const list = aList();
    list.motion().measure();
    list.motion().forget();
    list.places(140);
    list.draw();
    list.motion().innerBox('one')(null);
    list.motion().measure();
    list.places(180);
    list.draw();
    expect(list.moves).toEqual([]);
  });

  test('a carried row settles from its copy, another from its place', () => {
    const list = aList();
    list.motion().measureFrom('one', new DOMRect(0, 10, 10, 10));
    list.draw();
    list.motion().measureFrom('another', new DOMRect(0, 10, 10, 10));
    list.draw();
    expect(list.moves).toEqual(['translate(0px, -90px)']);
  });

  test('are measured as a second level comes, as for any other grouping', () => {
    const list = aList();
    // Read once as the change is drawn, once where it stands after.
    list.places(100, 148);
    list.draw({ ...ONE_LEVEL, subgrouping: 'assignee' });
    expect(list.moves).toEqual(['translate(0px, -48px)']);
  });

  test('a line is handed the same function at every drawing, so its heading is not drawn again for it', () => {
    const list = aList();
    const before = list.motion().innerBox('group:todo');
    list.draw();
    expect(list.motion().innerBox('group:todo')).toBe(before);
    expect(list.motion().innerBox('group:done')).not.toBe(before);
  });
});
