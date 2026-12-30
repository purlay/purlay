/** A menu's items as a phone's sheet (D-539): what is off there, and why, is as in the menu. */
import { installDom } from '../testing/dom';
import { describe, expect, mock, test } from 'bun:test';
import { renderApp } from '../testing/render';
import { person } from '../testing/user';
import { ActionSheet } from './action-sheet';
import { MenuItem } from './menu';

installDom();

describe('an item that cannot be chosen, with a reason (#3011)', () => {
  test('is off with its reason as its description, and a press does nothing', async () => {
    const run = mock();
    const close = mock();
    const view = await renderApp(
      <ActionSheet title="Acts" open onClose={close} onClosed={() => undefined}>
        <MenuItem reason="Not yet verified" onSelect={run}>
          Grant
        </MenuItem>
      </ActionSheet>,
    );
    const row = view.getByRole('button', { name: 'Grant' });
    expect(row).toHaveProperty('disabled', true);
    expect(document.getElementById(row.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Not yet verified',
    );
    await person().click(row);
    expect(run).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    view.unmount();
  });
});
