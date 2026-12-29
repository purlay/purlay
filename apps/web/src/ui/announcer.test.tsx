/** The live regions of the frame belong to whoever the page is for: the next person finds nothing read out before (#694). */
import { describe, expect, test } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { personLeft } from '../lib/page-person';
import { installDom } from '../testing/dom';
import { Announcer, announce, announceForNow, useAnnounce } from './announcer';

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
  // The screens are drawn for the next person in a batch of the cache's own, which may come after a frame.
  await waitFor(() => {
    expect(taken.at(-1)).not.toBe(first);
  });
  first?.('polite', 'PUR-7 scored 12');
  await nextFrame();
  expect(said()).toBe('');
  taken.at(-1)?.('polite', 'PUR-9 scored 4');
  await nextFrame();
  expect(said()).toBe('PUR-9 scored 4');
});

describe.each(['polite', 'assertive'] as const)('what the %s region gets', (tone) => {
  /** Every text the region had, in order, as a screen reader is told of it. */
  const watch = (): (() => readonly string[]) => {
    const { container } = render(<Announcer />);
    const region = container.querySelector(`[aria-live="${tone}"]`);
    if (region === null) throw new Error('no region');
    const got: string[] = [];
    const keep = (records: readonly MutationRecord[]): void => {
      for (const { addedNodes } of records)
        for (const node of addedNodes) got.push(node.textContent ?? '');
    };
    const observer = new MutationObserver(keep);
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    return () => {
      keep(observer.takeRecords());
      return got;
    };
  };

  test('is the same sentence anew when it is said twice in a row', async () => {
    const got = watch();
    announce(tone, 'PUR-7 scored 12');
    await nextFrame();
    announce(tone, 'PUR-7 scored 12');
    await nextFrame();
    expect(got()).toEqual(['PUR-7 scored 12', 'PUR-7 scored 12']);
  });

  test('is withdrawn by the one who said it alone: the same sentence said again since stays', async () => {
    const { container } = render(<Announcer />);
    const said = (): string | null | undefined =>
      container.querySelector(`[aria-live="${tone}"]`)?.textContent;
    const withdrawFirst = announceForNow(tone, 'Signed in');
    await nextFrame();
    const withdrawSecond = announceForNow(tone, 'Signed in');
    // Before the second is in the region, and once it is.
    withdrawFirst();
    await nextFrame();
    expect(said()).toBe('Signed in');
    withdrawFirst();
    await nextFrame();
    expect(said()).toBe('Signed in');
    withdrawSecond();
    expect(said()).toBe('');
  });

  test('is the later of two said in one moment: it tells how things stand', async () => {
    const got = watch();
    announce(tone, '4 items');
    announce(tone, '3 items');
    await nextFrame();
    expect(got()).toEqual(['3 items']);
  });

  test('is the next person’s own first sentence, also when the last one heard the same', async () => {
    const got = watch();
    announce(tone, 'PUR-7 scored 12');
    await nextFrame();
    act(personLeft);
    announce(tone, 'PUR-7 scored 12');
    await nextFrame();
    expect(got()).toEqual(['PUR-7 scored 12', 'PUR-7 scored 12']);
  });
});
