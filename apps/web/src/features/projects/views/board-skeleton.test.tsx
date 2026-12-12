/** The Board while it loads (D-392): a column per status in its tone, so nothing changes colour when the cards arrive. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { SkeletonBoard } from './board-skeleton';

installDom();

describe('the Board’s skeleton', () => {
  test('says it is loading, and draws a column per status in its tone, its head a line in the hue, no band and no tint', async () => {
    const view = await renderApp(
      <SkeletonBoard label="Loading the project" hues={['neutral', 'blue', 'green']} />,
    );
    const status = view.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Loading the project');
    const columns = [...view.container.querySelectorAll<HTMLElement>('[data-skeleton-column]')];
    // Calm (D-402): no band, no tint; the hue is the 2px line under each head.
    expect(
      columns.map((column) =>
        column.firstElementChild?.className.split(' ').find((name) => name.startsWith('after:bg-')),
      ),
    ).toEqual(['after:bg-pill-neutral-dot', 'after:bg-pill-blue-dot', 'after:bg-pill-green-dot']);
    expect(columns.some((column) => column.innerHTML.includes('bg-board-tint-'))).toBe(false);
    expect(columns.some((column) => /(^|[" ])bg-pill-/.test(column.innerHTML))).toBe(false);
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
