/**
 * A waiting item panel keeps a row for each field the project's answer counts (#2179), and draws nothing under the properties
 * before that count is known.
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { PanelBodyWaiting } from './panel-waiting';

installDom();

const drawn = async (
  fields: number | null,
): Promise<{ readonly rows: number | null; readonly description: boolean }> => {
  const view = await renderApp(<PanelBodyWaiting fields={fields} />);
  const room = view.container.querySelector('[data-fields-waiting]');
  const found = {
    rows: room === null ? null : room.lastElementChild?.children.length,
    description: view.container.querySelector('[data-description-waiting]') !== null,
  };
  view.unmount();
  return { rows: found.rows ?? null, description: found.description };
};

describe('a waiting item panel’s room for the project’s fields (#2179)', () => {
  test('a row for each counted field, above the description', async () => {
    expect(await drawn(3)).toEqual({ rows: 3, description: true });
  });

  test('no section for a project with no fields', async () => {
    expect(await drawn(0)).toEqual({ rows: null, description: true });
  });

  test('nothing under the properties before the project has answered', async () => {
    expect(await drawn(null)).toEqual({ rows: null, description: false });
  });
});
