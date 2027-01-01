/**
 * An estimate for items of several projects chosen in the list over every project (#2939, D-563): the bar's own step, each item
 * judged by itself, what an archived project keeps said, and one Undo.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { installInView, type InView } from '../../../testing/in-view';
import { person } from '../../../testing/user';
import {
  choose,
  inGebze,
  inIzmir,
  inOld,
  openAllItems,
  type AllItemsWorld,
} from '../testing/all-items-world';
import { id, leave, must, settle, tallViewports, wholeLine } from '../testing/project-world';

installDom();
tallViewports();

let inView: InView;
beforeEach(() => {
  inView = installInView();
});
afterEach(() => {
  inView.restore();
});

const give = async (at: AllItemsWorld, typed: string): Promise<void> => {
  await person().click(within(must(at.bar())).getByRole('button', { name: 'Estimate' }));
  // ⌘K is loaded as it first opens: what is typed before its field has the focus goes nowhere.
  const field = await at.view.findByRole('combobox');
  await waitFor(() => {
    expect(document.activeElement === field).toBe(true);
  });
  await person().keyboard(`${typed}{Enter}`);
  await settle();
};

const estimates = (at: AllItemsWorld): readonly (number | null | undefined)[] =>
  [1, 2, 5].map((n) => at.held.get(id(n))?.estimateMinutes);

describe('an estimate over every project', () => {
  test('is drawn on the rows as it is sent, before the server answers', async () => {
    let answer = (): void => {
      throw new Error('no request arrived');
    };
    const at = await openAllItems({
      items: [inIzmir(1), inGebze(2)],
      arrives: async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      },
    });
    try {
      await choose(at, 1, 2);
      await give(at, '2sa');
      expect(estimates(at).slice(0, 2)).toEqual([null, null]);
      // Waited for, not counted in turns: the server is still holding the request, so what shows is drawn before its answer.
      expect(await at.view.findAllByText('2h')).toHaveLength(2);
      answer();
      await settle();
      expect(estimates(at).slice(0, 2)).toEqual([120, 120]);
    } finally {
      await leave(at);
    }
  });

  test('is given to those that take it, the archived project’s named, and Undo puts back each one’s own', async () => {
    const at = await openAllItems({
      items: [inIzmir(1, { estimateMinutes: 45 }), inGebze(2), inOld(5)],
    });
    try {
      await choose(at, 1, 2, 5);
      await give(at, '2sa');
      expect(estimates(at)).toEqual([120, 120, null]);
      expect(
        at.view.getByText(wholeLine('Not changed: ESK-5 (its project is archived)')),
      ).toBeDefined();
      await person().click(at.view.getByRole('button', { name: 'Undo' }));
      await settle();
      expect(estimates(at)).toEqual([45, null, null]);
    } finally {
      await leave(at);
    }
  });
});
