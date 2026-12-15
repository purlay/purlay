/**
 * The test DOM of a component test, there before the file's imports run: React decides when it is imported
 * whether a DOM exists, as Radix does (`radix-preload.ts`).
 *
 * `react-dom` reads `window` once, at import, and without one takes the path of a browser with no `input`
 * event (Internet Explorer 9): a text field's change is noticed only on a key or a selection change. A
 * component test registered its DOM in `beforeAll`, after its imports, so every field in every component test
 * ran on that path. A value changed with no key — `user-event`'s `clear`, a paste, `fireEvent.input` — never
 * reached `onChange`: the field showed it, React's state did not, and the next render for any reason drew the
 * old value back. In "finds a person by the plain letters of a Turkish name" the wall clock's minute ticked
 * between a `clear` and the next `type` (#1791), and "cag" came back in front of "ışık".
 *
 * Only for a file that calls `installDom()`, judged from its source: the API, database and script suites still
 * get no DOM, which is why this is not a plain DOM preload (`dom.ts`). `bun test --isolate` (every run the
 * repository makes) runs the preloads for each file in a global of its own, with `Bun.main` the file, so the
 * DOM goes with that file; `dom.ts` takes it away when the file ends. The repository never runs without
 * `--isolate`: such a run would run the preloads once, with `Bun.main` the first file, so a DOM that file asks for
 * would stay in the process until that file's `afterAll`, and every later file would get its own from `dom.ts`'s
 * `beforeAll`, after its imports (D-414).
 *
 * Listed in `bunfig.toml`.
 */
import { readFileSync } from 'node:fs';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { TEST_DOM_OPTIONS, asksForDom } from './dom-first';

if (/\.test\.tsx?$/u.test(Bun.main) && asksForDom(readFileSync(Bun.main, 'utf8')))
  GlobalRegistrator.register(TEST_DOM_OPTIONS);
