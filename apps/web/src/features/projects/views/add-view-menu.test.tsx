/**
 * "+ View"'s menu names a type not built yet, disabled and with the release it comes in; no standard type waits today, so the
 * menu is given one.
 */
import { describe, expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { person } from '../../../testing/user';
import { AddViewMenu } from './add-view-menu';

installDom();

describe('the + View menu', () => {
  test('lists a type not built yet disabled with its release, and choosing it makes nothing and keeps the menu open', async () => {
    const made: string[] = [];
    const view = render(
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: ['en'],
          load: () => Promise.resolve(en),
          target: { setAttribute: () => undefined },
        }}
      >
        <AddViewMenu
          className=""
          rove={{}}
          onMake={(kind) => made.push(kind)}
          onCustomize={() => undefined}
          upcoming={[{ id: 'workload', label: 'projects.view.calendar', glyph: 'calendar' }]}
        />
      </I18nProvider>,
    );
    await person().click(await view.findByRole('button', { name: 'Add view' }));
    const menu = await view.findByRole('menu', { name: 'Add view' });
    const upcoming = within(menu).getAllByRole('menuitem').at(-2);
    expect(upcoming?.getAttribute('aria-disabled')).toBe('true');
    const reason = document.getElementById(upcoming?.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe('Coming in 0.11');
    await person().click(upcoming ?? menu);
    expect(made).toEqual([]);
    expect(menu.isConnected).toBe(true);
    view.unmount();
  });
});
