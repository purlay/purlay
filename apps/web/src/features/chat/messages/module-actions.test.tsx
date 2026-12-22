/**
 * A module's item in a message's menu while its chunk is on its way (D-460): drawn as its manifest says it, not to be chosen,
 * and, like the item it stands for, with no letter while single keys are off (D-453).
 */
import { describe, expect, test } from 'bun:test';
import type { MessageActionOf } from '../../../modules/registry';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { aMessage } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Button } from '../../../ui/button';
import { Menu } from '../../../ui/menu';
import { singleKeysKey } from '../../shortcuts/single-keys';
import { SingleKeysProvider } from '../../shortcuts/single-keys-context';
import { ModuleMessageItems } from './module-actions';

installDom();

/** An item whose chunk never comes: it stays the stand-in for as long as the test looks. */
const waiting: MessageActionOf = {
  module: 'projects',
  action: {
    label: 'projects.ideas.fromMessage.convert',
    glyph: 'idea',
    shortcut: 'F',
    load: () => new Promise(() => undefined),
  },
};

const openWith = async (singleKeys: 'on' | 'off'): Promise<HTMLElement> => {
  const storage = memoryStorage();
  storage.setItem(singleKeysKey('user-1'), singleKeys);
  const view = await renderApp(
    <SingleKeysProvider userId="user-1">
      <Menu trigger={<Button>More</Button>}>
        <ModuleMessageItems actions={[waiting]} message={aMessage(1)} />
      </Menu>
    </SingleKeysProvider>,
    { storage },
  );
  await person().click(view.getByRole('button', { name: 'More' }));
  return view.getByRole('menuitem', { name: /Turn into idea/ });
};

describe('a module item whose chunk is on its way', () => {
  test('is drawn with its letter, not to be chosen, while single keys are on', async () => {
    const item = await openWith('on');
    expect(item.hasAttribute('data-disabled')).toBe(true);
    expect(item.querySelector('kbd')?.textContent).toBe('F');
  });

  test('has no letter while single keys are off (D-453), as the item it stands for has none', async () => {
    const item = await openWith('off');
    expect(item.hasAttribute('data-disabled')).toBe(true);
    expect(item.querySelector('kbd')).toBeNull();
    expect(item.getAttribute('aria-keyshortcuts')).toBeNull();
  });
});
