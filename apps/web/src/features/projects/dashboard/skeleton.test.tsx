/**
 * The dashboard's loading frame (spec §8): a screen reader hears one status, "Loading the dashboard", and axe finds the name
 * it is given allowed, which it is only on an element with a role.
 */
import { expect, test } from 'bun:test';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { DashboardLoading } from './skeleton';

installDom();

test('the loading frame is one named, busy status that axe passes', async () => {
  const view = await renderApp(<DashboardLoading />);
  const status = view.getByRole('status', { name: 'Loading the dashboard' });
  expect(status.getAttribute('aria-busy')).toBe('true');
  await expectNoAxeViolations(view.container);
});
