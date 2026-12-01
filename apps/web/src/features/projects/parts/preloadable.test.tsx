/**
 * A chunk fetched while the screen is idle is drawn at once when it is opened, never behind a fallback (D-369); one not
 * fetched yet is drawn through the nearest Suspense as before; a failed fetch is asked again.
 */
import { describe, expect, test } from 'bun:test';
import { Suspense } from 'react';
import { render, waitFor } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { preloadable, usePreloadWhenIdle } from './preloadable';

installDom();

const Greeting = ({ name }: { readonly name: string }): React.JSX.Element => (
  <p>{`Merhaba ${name}`}</p>
);
const aChunk = (): { loads: () => number; load: () => Promise<{ default: typeof Greeting }> } => {
  let loads = 0;
  return {
    loads: (): number => loads,
    load: (): Promise<{ default: typeof Greeting }> => {
      loads += 1;
      return Promise.resolve({ default: Greeting });
    },
  };
};

describe('a preloadable component', () => {
  test('fetched before it is opened, it is drawn in the same render, its fallback never shown', async () => {
    const chunk = aChunk();
    const { Component, preload } = preloadable(chunk.load);
    await preload();
    const view = render(
      <Suspense fallback={<p>Yükleniyor</p>}>
        <Component name="Çağla" />
      </Suspense>,
    );
    expect(view.queryByText('Yükleniyor')).toBeNull();
    expect(view.getByText('Merhaba Çağla')).toBeTruthy();
    expect(chunk.loads()).toBe(1);
  });

  test('not fetched yet, it waits behind the fallback and then draws, fetching once', async () => {
    const chunk = aChunk();
    const { Component, preload } = preloadable(chunk.load);
    const view = render(
      <Suspense fallback={<p>Yükleniyor</p>}>
        <Component name="Ayşe" />
      </Suspense>,
    );
    expect(view.getByText('Yükleniyor')).toBeTruthy();
    await waitFor(() => {
      expect(view.getByText('Merhaba Ayşe')).toBeTruthy();
    });
    await preload();
    expect(chunk.loads()).toBe(1);
  });

  test('a failed fetch is forgotten, so the next one asks again', async () => {
    let attempts = 0;
    const { preload } = preloadable(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ default: Greeting });
    });
    const failed = await preload().then(
      () => null,
      (error: unknown) => error,
    );
    expect(failed).toEqual(new Error('offline'));
    expect(await preload()).toBe(Greeting);
    expect(attempts).toBe(2);
  });
});

describe('preloads when idle', () => {
  test('runs each once the screen is drawn and the page is idle, and a failure is left to the opening', async () => {
    const ran: string[] = [];
    const preloads = [
      (): Promise<void> => {
        ran.push('board');
        return Promise.resolve();
      },
      (): Promise<void> => {
        ran.push('panel');
        return Promise.reject(new Error('offline'));
      },
    ];
    const Screen = (): null => {
      usePreloadWhenIdle(preloads);
      return null;
    };
    render(<Screen />);
    await waitFor(() => {
      expect(ran).toEqual(['board', 'panel']);
    });
  });
});
