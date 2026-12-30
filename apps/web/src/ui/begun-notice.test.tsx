/**
 * The line of words brought back (#2483): what it says is read out too, as no focus moves to it, and again as something else
 * changed, but not as the person enters what it asked for.
 */
import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../testing/dom';
import { renderApp } from '../testing/render';
import { Announcer, announce } from './announcer';
import { BegunNotice } from './begun-notice';

installDom();

type Shown = Partial<React.ComponentProps<typeof BegunNotice>>;
const ignored = (): void => undefined;

/** The line on a page with its live region: what it shows, and what was read out since it was last asked. */
const onAPage = async (
  first: Shown,
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly becomes: (next: Shown) => void;
  readonly heard: () => Promise<string>;
}> => {
  let show: (next: Shown) => void = ignored;
  const Form = (): React.JSX.Element => {
    const [shown, setShown] = useState(first);
    show = setShown;
    return <BegunNotice back={false} onClear={ignored} {...shown} />;
  };
  const view = await renderApp(
    <>
      <Announcer />
      <Form />
    </>,
  );
  return {
    view,
    becomes: (next): void => {
      act(() => {
        show(next);
      });
    },
    heard: async (): Promise<string> => {
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      const words = view.container.querySelector('[aria-live="polite"]')?.textContent ?? '';
      announce('polite', '');
      return words;
    },
  };
};

test('is read out as it comes, and again when something else changed', async () => {
  const { view, becomes, heard } = await onAPage({});
  expect(await heard()).toBe('');
  expect(view.queryByRole('button', { name: 'Clear' })).toBeNull();
  becomes({ back: true });
  expect(await heard()).toBe('The draft you closed is back');
  becomes({ back: true, meanwhile: ['Name', 'Due'], joined: ['Types'] });
  expect(await heard()).toBe(
    'The draft you closed is back. Changed meanwhile: Name and Due. Saving puts yours in its place. ' +
      'Changed meanwhile: Types. Saving adds your changes to it.',
  );
});

test('is not read out again over the person as they enter what it asked for', async () => {
  const asks = { back: true, again: ['Lead'], notKept: ['User name', 'Password'] };
  const { view, becomes, heard } = await onAPage(asks);
  expect(await heard()).toContain('User name and Password');
  becomes({ ...asks, notKept: ['Password'] });
  expect(view.getByText(/are not kept: Password$/)).toBeDefined();
  expect(await heard()).toBe('');
  becomes({ back: true });
  expect(await heard()).toBe('');
  // Taken out again, it is asked for anew.
  becomes({ back: true, notKept: ['Password'] });
  expect(await heard()).toContain('Password');
});
