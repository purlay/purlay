/** The mark of an item left out of a change of many: its tip under a mouse, its reason pressed for by a finger (#2772). */
import { afterEach, describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { person } from '../../../testing/user';
import { TooltipProvider } from '../../../ui/tooltip';
import { TOUCH_ONLY_QUERY } from '../../../ui/touch-only';
import { LeftOutMark } from './left-out-mark';

installDom();

const WHY = 'You don’t have permission to do this here.';
const matchMedia = window.matchMedia.bind(window);

afterEach(() => {
  window.matchMedia = matchMedia;
});

const mount = async (
  touch: boolean,
): Promise<{ readonly view: ReturnType<typeof render>; readonly rowPresses: () => number }> => {
  window.matchMedia = (query: string): MediaQueryList => {
    const found = matchMedia(query);
    if (query === TOUCH_ONLY_QUERY) Object.defineProperty(found, 'matches', { value: touch });
    return found;
  };
  let presses = 0;
  const view = render(
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <TooltipProvider>
        {/* The row, whose press opens the item. */}
        <div
          onClick={() => {
            presses += 1;
          }}
        >
          <LeftOutMark words={WHY} tabIndex={0} />
        </div>
      </TooltipProvider>
    </I18nProvider>,
  );
  await view.findByRole('button', { name: /permission/ });
  return { view, rowPresses: () => presses };
};

describe('the mark of an item left out', () => {
  test('a finger presses it for its reason, and the row is not pressed', async () => {
    const { view, rowPresses } = await mount(true);
    await person().click(view.getByRole('button', { name: /permission/ }));
    const reason = await view.findByRole('dialog', { name: 'Not changed' });
    expect(reason.textContent).toBe(WHY);
    await person().click(reason);
    expect(rowPresses()).toBe(0);
  });

  test('under a mouse its press is the row’s own, and no dialog comes', async () => {
    const { view, rowPresses } = await mount(false);
    await person().click(view.getByRole('button', { name: /permission/ }));
    expect(view.queryByRole('dialog')).toBeNull();
    expect(rowPresses()).toBe(1);
  });
});
