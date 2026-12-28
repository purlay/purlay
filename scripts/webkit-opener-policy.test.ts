/**
 * WebKit's browser tests are served without `Cross-Origin-Opener-Policy`, and nothing else is (D-513, #1368). That the product
 * sends it is `serving-the-client.test.ts`'s; that the server of each engine does as it is told is `frame.e2e.ts`'s.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const directory = mkdtempSync(join(tmpdir(), 'purlay-opener-policy-'));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const HEADER = 'cross-origin-opener-policy';
/** Asked in a process of its own: the files are other areas' (D-341). `TMPDIR` is where the configuration makes its certificate. */
const said = (cwd: string, args: readonly string[], env: Record<string, string> = {}): unknown => {
  const asked = Bun.spawnSync(['bun', '--no-env-file', ...args], {
    cwd: join(ROOT, cwd),
    env: { ...process.env, TMPDIR: directory, ...env },
  });
  if (asked.exitCode !== 0) throw new Error(asked.stderr.toString());
  return JSON.parse(asked.stdout.toString());
};

describe('the opener policy in the browser tests', () => {
  test('is left out by the server of WebKit and by no other', () => {
    const servers = said(
      'apps/web',
      [
        '-e',
        `const { default: { projects, webServer } } = await import('./playwright.config.ts');
         console.log(JSON.stringify(projects.map(({ name }, at) => [name, webServer[at].command])));`,
      ],
      { PURLAY_E2E_ENGINES: 'webkit,firefox', PURLAY_E2E_PROJECT: '' },
    ) as [string, string][];
    const engines = servers.map(([name]) => name);
    for (const engine of ['chromium-dark', 'webkit', 'firefox']) expect(engines).toContain(engine);
    const without = servers.filter(([, command]) => command.includes('--no-opener-policy'));
    expect(without.map(([name]) => name)).toEqual(['webkit']);
  });

  test('is all that the preload takes out of the document’s headers', () => {
    const ask = [
      '-e',
      `const { DOCUMENT_HEADERS } = await import('./src/ingress/http/edge.ts');
       console.log(JSON.stringify(DOCUMENT_HEADERS));`,
    ];
    const product = said('apps/api', ask) as Record<string, string>;
    const preloaded = said('apps/api', [
      '--preload',
      './src/testing/no-opener-policy-preload.ts',
      ...ask,
    ]);
    expect(product[HEADER]).toBe('same-origin');
    const rest = Object.entries(product).filter(([name]) => name !== HEADER);
    expect(preloaded).toEqual(Object.fromEntries(rest));
  });

  /**
   * The fix is WebKit's (its pull request 75569), so only another engine ends the exception, and the update that brings one is
   * where it is asked. Measured faulty with 1.65.1 and 1.66.1.
   */
  test('is asked about again when Playwright brings another WebKit', () => {
    const { devDependencies } = JSON.parse(
      readFileSync(join(ROOT, 'apps/web/package.json'), 'utf8'),
    ) as { devDependencies: Record<string, string> };
    expect(
      devDependencies['@playwright/test'],
      'Another WebKit: if it carries WebKit pull request 75569, take the exception back as D-513 says. If not, name this version here.',
    ).toBe('1.65.1');
  });
});
