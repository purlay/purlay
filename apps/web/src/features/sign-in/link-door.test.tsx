/**
 * The door of a page whose link carries a token: the address is clean before the page's own code is asked for, whether
 * that code comes late, or never, and the page is still given the token.
 */
import { afterEach, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { installDom } from '../../testing/dom';
import { LinkDoor, type ArrivedLink } from './link-door';

installDom();

const TOKEN = 'd'.repeat(64);
const PAGE = '/sign-in/password';

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

test('the token leaves the address before the code is asked for, and waits for the page', async () => {
  window.history.replaceState(null, '', `${PAGE}#${TOKEN}`);
  const askedAt: string[] = [];
  let arrive: () => void = () => undefined;
  const Page = lazy(async () => {
    askedAt.push(window.location.href);
    await new Promise<void>((resolve) => {
      arrive = resolve;
    });
    return {
      default: ({ link }: { readonly link: ArrivedLink }): React.JSX.Element => <p>{link.hash}</p>,
    };
  });
  const view = render(
    <LinkDoor page={PAGE}>
      {(link) => (
        <Suspense fallback={<p>waiting</p>}>
          <Page link={link} />
        </Suspense>
      )}
    </LinkDoor>,
  );
  expect(view.getByText('waiting')).toBeDefined();
  expect(askedAt).toEqual([new URL(PAGE, window.location.href).href]);
  await act(async () => {
    arrive();
    await Promise.resolve();
  });
  expect(await view.findByText(`#${TOKEN}`)).toBeDefined();
});
