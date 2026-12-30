// Area web-testing: ids ascending; areas.ts says what belongs here.
import type { Mutation } from '../mutate';

export const WEB_TESTING: readonly Mutation[] = [
  {
    id: 'audit-lets-a-key-into-a-name',
    why: 'a control whose key is read in its name passes every component audit (WCAG 2.5.3, #2833)',
    file: 'apps/web/src/testing/axe.ts',
    find: "  expect(keysInNames(container).join('\\n')).toBe('');\n",
    replace: '',
    tests: ['apps/web/src/testing/axe.test.tsx'],
  },
  {
    id: 'component-dom-after-imports',
    why: 'every component test runs React on the path of a browser with no input event: a field changed with no key (clear, paste) never reaches onChange, and a render that comes later for another reason draws the old value back (#1791)',
    file: 'apps/web/src/testing/dom-preload.ts',
    find: '  GlobalRegistrator.register(TEST_DOM_OPTIONS);\n  sayNodesInWords();\n',
    replace: '  void [TEST_DOM_OPTIONS, sayNodesInWords];\n',
    tests: ['apps/web/src/testing/dom-preload.test.tsx'],
  },
  {
    id: 'component-file-with-a-late-dom-let-in',
    why: 'component test files run together without --isolate fail by the hundred for no reason of the code’s, and nothing says that the flag is missing (#2180)',
    file: 'apps/web/src/testing/dom.ts',
    find: '  if (!GlobalRegistrator.isRegistered)\n    throw',
    replace: '  if (false)\n    throw',
    tests: ['apps/web/src/testing/dom.test.ts'],
  },
  {
    id: 'element-in-a-failure-printed-whole',
    why: 'a failed expect that was handed an element prints all of happy-dom, half a minute or more for one line, and then does not say which element it was (#2966)',
    file: 'apps/web/src/testing/dom-preload.ts',
    find: '  sayNodesInWords();\n',
    replace: '  void sayNodesInWords;\n',
    tests: ['apps/web/src/testing/element-words.test.tsx'],
  },
];
