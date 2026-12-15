/** The Board while it loads (D-418): a column per status in its well, its pill in its tone, so nothing changes colour when the cards arrive. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { SkeletonBoard } from './board-skeleton';

installDom();

describe('the Board’s skeleton', () => {
  test('says it is loading, and draws a column per status in its well, its head’s pill in the hue, no tint', async () => {
    const view = await renderApp(
      <SkeletonBoard label="Loading the project" hues={['neutral', 'blue', 'green']} />,
    );
    const status = view.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Loading the project');
    const columns = [...view.container.querySelectorAll<HTMLElement>('[data-skeleton-column]')];
    // The Board's own frame (D-418): every column the same neutral well, the hue only on its head's pill.
    expect(
      columns.every((column) => column.className.split(' ').includes('bg-board-tint-neutral')),
    ).toBe(true);
    expect(
      columns.map((column) =>
        column
          .querySelector('[data-skeleton-pill]')
          ?.className.split(' ')
          .find((name) => name.startsWith('bg-pill-')),
      ),
    ).toEqual(['bg-pill-neutral-bg', 'bg-pill-blue-bg', 'bg-pill-green-bg']);
    expect(columns.some((column) => /bg-board-tint-(?!neutral)/.test(column.outerHTML))).toBe(
      false,
    );
    view.unmount();
  });

  test('holds the meter’s line under every head where a column has a work-in-progress limit, so nothing moves (D-396)', async () => {
    const heads = async (wipRow: boolean): Promise<number[]> => {
      const view = await renderApp(
        <SkeletonBoard label="Loading" hues={['neutral', 'blue']} wipRow={wipRow} />,
      );
      const counts = [
        ...view.container.querySelectorAll<HTMLElement>('[data-skeleton-column]'),
      ].map((column) => column.firstElementChild?.children.length ?? 0);
      view.unmount();
      return counts;
    };
    expect(await heads(false)).toEqual([2, 2]);
    expect(await heads(true)).toEqual([3, 3]);
  });
});
