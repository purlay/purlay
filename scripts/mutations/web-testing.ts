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
];
