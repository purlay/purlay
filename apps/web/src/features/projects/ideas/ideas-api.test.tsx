/**
 * Fikirler's client as the app builds it (D-450): from the `Http` the shell's provider made, when no test hands one in — the
 * endpoints over the browser's own `fetch`, and one client for every screen of the place.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { ApiProvider } from '../../../data/api-provider';
import type { IdeasApi } from '../../../data/endpoints/ideas';
import { installDom } from '../../../testing/dom';
import { useIdeasApi } from './ideas-api';

installDom();

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** The browser's fetch answering `answer` to everything, and the addresses it was asked. */
const fetchAnswering = (answer: unknown): string[] => {
  const asked: string[] = [];
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (input: string | URL | Request): Promise<Response> => {
        asked.push(input instanceof Request ? input.url : input.toString());
        return Promise.resolve(Response.json(answer));
      },
      { preconnect: realFetch.preconnect },
    ),
  );
  return asked;
};

describe('Fikirler’s client in the app', () => {
  test('is built from the shell’s Http, asks the browser’s fetch, and is one client for every screen', async () => {
    const asked = fetchAnswering({ unseen: 2 });
    const seen: IdeasApi[] = [];
    const Probe = (): null => {
      seen.push(useIdeasApi());
      return null;
    };
    render(
      <ApiProvider>
        <Probe />
        <Probe />
      </ApiProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(await seen[0]?.ideaSummary(WORKSPACE)).toEqual({ unseen: 2 });
    expect(asked).toEqual([`/api/workspaces/${WORKSPACE}/ideas/summary`]);
  });
});
