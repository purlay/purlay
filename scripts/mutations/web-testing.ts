// Area web-testing: ids ascending; areas.ts says what belongs here.
import type { Mutation } from '../mutate';

export const WEB_TESTING: readonly Mutation[] = [
  {
    id: 'component-dom-after-imports',
    why: 'every component test runs React on the path of a browser with no input event: a field changed with no key (clear, paste) never reaches onChange, and a render that comes later for another reason draws the old value back (#1791)',
    file: 'apps/web/src/testing/dom-preload.ts',
    find: '  GlobalRegistrator.register(TEST_DOM_OPTIONS);\n',
    replace: '  void TEST_DOM_OPTIONS;\n',
    tests: ['apps/web/src/testing/dom-preload.test.tsx'],
  },
  {
    id: 'screenshot-step-at-playwrights-default',
    why: 'a projects picture counts a pixel only past a colour distance of 0.2, so a ground recoloured by a token step (the dark Board well, D-421) passes against a stale baseline (#1830)',
    file: 'apps/web/e2e/screenshot-tolerance.ts',
    find: 'export const TOKEN_STEP = { threshold: 0.01 } as const;',
    replace: 'export const TOKEN_STEP = { threshold: 0.2 } as const;',
    tests: ['apps/web/e2e/screenshot-tolerance.test.ts'],
  },
  {
    id: 'still-picture-allows-the-suites-share',
    why: 'the Board, the List and the New project dialog pass with up to 0.2 % of their pixels changed, so a count moved into its pill (D-418) passes against a stale baseline (#1830)',
    file: 'apps/web/e2e/screenshot-tolerance.ts',
    find: 'export const STILL = { ...TOKEN_STEP, maxDiffPixels: 0 } as const;',
    replace: 'export const STILL = { ...TOKEN_STEP } as const;',
    tests: ['apps/web/e2e/screenshot-tolerance.test.ts'],
  },
];
