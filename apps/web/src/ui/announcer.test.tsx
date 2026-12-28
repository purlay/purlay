/** The live regions of the frame belong to whoever the page is for: the next person finds nothing read out before (#694). */
import { expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { personLeft } from '../lib/page-person';
import { installDom } from '../testing/dom';
import { Announcer, announce, useAnnounce } from './announcer';

installDom();

const nextFrame = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

const mount = (): {
  readonly said: () => string;
  readonly taken: (typeof announce)[];
} => {
  const taken: (typeof announce)[] = [];
  const Screen = (): null => {
    taken.push(useAnnounce());
    return null;
  };
  const { container } = render(
    <>
      <Announcer />
      <Screen />
    </>,
  );
  return {
    taken,
    said: () =>
      [...container.querySelectorAll('[data-announcer]')].map((each) => each.textContent).join(''),
  };
};

test('what was read out goes with the person, and what was about to be is not said', async () => {
  const { said } = mount();
  announce('polite', 'PUR-7 scored 12');
  await nextFrame();
  expect(said()).toBe('PUR-7 scored 12');
  announce('assertive', 'PUR-8 was not made');
  act(personLeft);
  await nextFrame();
  expect(said()).toBe('');
});

test('an answer that comes after they have left is not read out; the next one’s own is', async () => {
  const { said, taken } = mount();
  const [first] = taken;
  act(personLeft);
  await nextFrame();
  first?.('polite', 'PUR-7 scored 12');
  await nextFrame();
  expect(said()).toBe('');
  taken.at(-1)?.('polite', 'PUR-9 scored 4');
  await nextFrame();
  expect(said()).toBe('PUR-9 scored 4');
});
