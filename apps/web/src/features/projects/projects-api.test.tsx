/**
 * Projects' client as the app builds it (D-367): from the `Http` the shell's provider made, when no test hands one in — the
 * module's endpoints over the browser's own `fetch`, one client for every screen of the module.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ProjectOverview } from '@purlay/types';
import { ApiProvider } from '../../data/api-provider';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { installDom } from '../../testing/dom';
import { useProjectsApi } from './projects-api';

installDom();

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('projects’ client in the app', () => {
  test('is built from the shell’s Http, asks the browser’s fetch, and is one client for every screen', async () => {
    const overview: ProjectOverview = { rows: [], noProjectCount: 0, myOpenCount: 0 };
    const asked: string[] = [];
    spyOn(globalThis, 'fetch').mockImplementation(
      Object.assign(
        (input: string | URL | Request): Promise<Response> => {
          asked.push(input instanceof Request ? input.url : input.toString());
          return Promise.resolve(Response.json(overview));
        },
        { preconnect: realFetch.preconnect },
      ),
    );
    const seen: ProjectsApi[] = [];
    const Probe = (): null => {
      seen.push(useProjectsApi());
      return null;
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ApiProvider>
          <Probe />
          <Probe />
        </ApiProvider>
      </QueryClientProvider>,
    );
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(await seen[0]?.projectOverview(WORKSPACE, '2026-11-30')).toEqual(overview);
    expect(asked).toEqual([`/api/workspaces/${WORKSPACE}/project-overview?today=2026-11-30`]);
  });
});
