/** Where the focus goes from the item panel's Repeats line as the line goes (D-521): never to the page's body. */
import { describe, expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import type { ItemRead } from '../../../data/endpoints/projects-item-repeats';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import { holdDay } from '../../../testing/hold-day';
import { ITEMS, id, must, recordOf } from '../testing/project-world';
import { ItemRepeatLine } from './item-repeat-line';

installDom();
// The line says its next day by how far it is from today.
holdDay('2098-12-28');

const PLAIN: ItemRead = recordOf(must(ITEMS[0]));
const REPEATING: ItemRead = {
  ...PLAIN,
  repeat: {
    id: id(900),
    projectId: id(901),
    occursOn: '2098-12-28',
    rule: { unit: 'week' },
    nextOn: '2099-01-04',
    pausedAt: null,
    setBy: null,
  },
};

const page = (item: ItemRead): React.JSX.Element => (
  <I18nProvider
    ports={{
      storage: memoryStorage(),
      languages: ['en'],
      load: () => Promise.resolve(en),
      target: { setAttribute: () => undefined },
    }}
  >
    <button type="button">Elsewhere</button>
    <div data-item-panel="">
      <button type="button">Priority</button>
      <ItemRepeatLine item={item} canEdit onOpen={() => undefined} />
      <button type="button">Add a label</button>
    </div>
  </I18nProvider>
);

describe('the line of an item that repeats, as its repeat is deleted', () => {
  test('gives the focus on it to the property before it, and takes none that is elsewhere', async () => {
    const view = render(page(REPEATING));
    const all = within(view.container);
    const line = await all.findByRole('button', { name: /January\u00a04/ });
    line.focus();
    expectFocusOn(line);
    view.rerender(page(PLAIN));
    expect(all.queryByRole('button', { name: /January\u00a04/ })).toBeNull();
    expectFocusOn(all.getByRole('button', { name: 'Priority' }));

    view.rerender(page(REPEATING));
    all.getByRole('button', { name: 'Elsewhere' }).focus();
    view.rerender(page(PLAIN));
    expectFocusOn(all.getByRole('button', { name: 'Elsewhere' }));
  });
});
