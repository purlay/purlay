/**
 * The server is told the language the person reads in (D-533): once, when it holds another, with notifications off as
 * with them on; never when it holds the same one, and not said to the person when it is refused.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  held: MeResponse['locale'],
  setLocale: Api['setLocale'],
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const me: MeResponse = { ...aSession(), ...(held === undefined ? {} : { locale: held }) };
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/settings/preferences',
    api: aSignedInApi({ me: () => Promise.resolve(me), setLocale }),
    locale: 'tr',
  });
  await settle();
  await view.findByRole('heading', { level: 1, name: 'Tercihler' });
  return view;
};

const recorder = (): { told: string[]; setLocale: Api['setLocale'] } => {
  const told: string[] = [];
  return {
    told,
    setLocale: (locale): Promise<void> => {
      told.push(locale);
      return Promise.resolve();
    },
  };
};

describe('the language the server writes in', () => {
  test('is told when the server holds another, once, and again when the person changes it', async () => {
    const { told, setLocale } = recorder();
    const view = await open('en', setLocale);
    expect(told).toEqual(['tr']);
    await person().click(view.getByRole('radio', { name: 'English' }));
    await settle();
    expect(told).toEqual(['tr', 'en']);
    view.unmount();
  });

  test('is not told when the server holds it, nor to a server that does not say', async () => {
    for (const held of ['tr', undefined] as const) {
      const { told, setLocale } = recorder();
      const view = await open(held, setLocale);
      expect(told).toEqual([]);
      view.unmount();
    }
  });

  test('two changes at once reach the server in the order they were made', async () => {
    const told: string[] = [];
    const answers: (() => void)[] = [];
    const view = await open('tr', async (locale): Promise<void> => {
      told.push(locale);
      await new Promise<void>((resolve) => answers.push(resolve));
    });
    await person().click(view.getByRole('radio', { name: 'English' }));
    await settle();
    await person().click(view.getByRole('radio', { name: 'Türkçe' }));
    await settle();
    expect(told).toEqual(['en']);
    answers.shift()?.();
    await settle();
    expect(told).toEqual(['en', 'tr']);
    answers.shift()?.();
    await settle();
    expect(told).toHaveLength(2);
    view.unmount();
  });

  test('refused, the page stays in the language chosen and does not ask in a loop', async () => {
    let asked = 0;
    const view = await open('en', () => {
      asked += 1;
      return Promise.reject(new ApiError(500, 'INTERNAL', 'no'));
    });
    await settle();
    expect(asked).toBe(1);
    expect(view.queryByRole('alert')).toBeNull();
    expect(view.getByRole('heading', { level: 1, name: 'Tercihler' })).toBeDefined();
    view.unmount();
  });
});
