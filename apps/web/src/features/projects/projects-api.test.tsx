/**
 * Projects' client as the app builds it (D-367): from the `Http` the shell's provider made, when no test hands one in — the
 * module's endpoints over the browser's own `fetch`, one client for every screen of the module, and every project it makes
 * named in the language the screen shows.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ProjectOverview } from '@purlay/types';
import { ApiProvider } from '../../data/api-provider';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { en } from '../../i18n/catalogue/en';
import { tr } from '../../i18n/catalogue/tr';
import { I18nProvider } from '../../i18n/i18n-provider';
import type { Locale } from '../../i18n/types';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { useProjectsApi } from './projects-api';

installDom();

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Asked {
  readonly url: string;
  readonly body: unknown;
}

/** The browser's fetch answering `answer` to everything, and what it was asked. */
const fetchAnswering = (answer: unknown): Asked[] => {
  const asked: Asked[] = [];
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const url = input instanceof Request ? input.url : input.toString();
        const text = typeof init?.body === 'string' ? init.body : null;
        asked.push({ url, body: text === null ? null : (JSON.parse(text) as unknown) });
        return Promise.resolve(Response.json(answer));
      },
      { preconnect: realFetch.preconnect },
    ),
  );
  return asked;
};

/** The clients the probes held, drawn in the app's providers with the screen in `locale`. */
const clientsIn = async (locale: Locale, probes = 1): Promise<ProjectsApi[]> => {
  const seen: ProjectsApi[] = [];
  const Probe = (): null => {
    seen.push(useProjectsApi());
    return null;
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: [locale],
          load: (wanted) => Promise.resolve(wanted === 'tr' ? tr : en),
          target: { setAttribute: () => undefined },
        }}
      >
        <ApiProvider>
          {Array.from({ length: probes }, (_, at) => (
            <Probe key={at} />
          ))}
        </ApiProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  return seen;
};

describe('projects’ client in the app', () => {
  test('is built from the shell’s Http, asks the browser’s fetch, and is one client for every screen', async () => {
    const overview: ProjectOverview = { rows: [], noProjectCount: 0, myOpenCount: 0 };
    const asked = fetchAnswering(overview);
    const seen = await clientsIn('en', 2);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(await seen[0]?.projectOverview(WORKSPACE, '2026-11-30')).toEqual(overview);
    expect(asked.map((each) => each.url)).toEqual([
      `/api/workspaces/${WORKSPACE}/project-overview?today=2026-11-30`,
    ]);
  });

  test('makes a project in the language the screen shows, so its template’s words are that language’s', async () => {
    for (const locale of ['tr', 'en'] as const) {
      const asked = fetchAnswering({});
      const [client] = await clientsIn(locale);
      await client
        ?.createProject(WORKSPACE, { templateId: 'staged-delivery', name: 'İzmir' })
        .catch(() => undefined);
      expect(asked.map((each) => each.body)).toEqual([
        { locale, templateId: 'staged-delivery', name: 'İzmir' },
      ]);
    }
  });
});
