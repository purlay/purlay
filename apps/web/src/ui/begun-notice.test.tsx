/** The line of words brought back (#2483): what it says is read out too, as no focus moves to it, and again as it changes. */
import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../testing/dom';
import { renderApp } from '../testing/render';
import { Announcer } from './announcer';
import { BegunNotice } from './begun-notice';

installDom();

const ignored = (): void => undefined;

test('is read out as it comes, and again when something else changed', async () => {
  type Shown = Partial<React.ComponentProps<typeof BegunNotice>>;
  let show: (next: Shown) => void = ignored;
  const Form = (): React.JSX.Element => {
    const [shown, setShown] = useState<Shown>({});
    show = setShown;
    return <BegunNotice back={false} onClear={ignored} {...shown} />;
  };
  const view = await renderApp(
    <>
      <Announcer />
      <Form />
    </>,
  );
  const becomes = (next: Shown): void => {
    act(() => {
      show(next);
    });
  };
  const said = async (): Promise<string | null | undefined> => {
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    return view.container.querySelector('[aria-live="polite"]')?.textContent;
  };
  expect(await said()).toBe('');
  expect(view.queryByRole('button', { name: 'Clear' })).toBeNull();
  becomes({ back: true });
  expect(await said()).toBe('The draft you closed is back');
  becomes({ back: true, meanwhile: ['Name', 'Due'], joined: ['Types'] });
  expect(await said()).toBe(
    'The draft you closed is back. Changed meanwhile: Name and Due. Saving puts yours in its place. ' +
      'Changed meanwhile: Types. Saving adds your changes to it.',
  );
});
