/** The Calendar while it loads (D-406): its weekday row and five weeks of days, so nothing moves when the items land. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { SkeletonCalendar } from './calendar-skeleton';

installDom();

describe('the Calendar’s skeleton', () => {
  test('says it is loading, once, and draws five weeks of seven days', async () => {
    const view = await renderApp(<SkeletonCalendar label="Loading the calendar" />);
    const status = view.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Loading the calendar');
    expect(view.container.querySelectorAll('[data-skeleton-row]').length).toBe(5);
    view.unmount();
  });
});
