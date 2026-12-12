/** The Timeline while it loads (D-398): its outline and its scale, a few bars on the lanes, so nothing moves when they land. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { SkeletonTimeline } from './timeline-skeleton';

installDom();

describe('the Timeline’s skeleton', () => {
  test('says it is loading, once, and draws rows of an outline line and a bar', async () => {
    const view = await renderApp(<SkeletonTimeline label="Loading the timeline" />);
    const status = view.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Loading the timeline');
    const rows = view.container.querySelectorAll('[data-skeleton-row]');
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const row of rows) expect(row.querySelectorAll('.skeleton-shimmer').length).toBe(2);
    view.unmount();
  });
});
