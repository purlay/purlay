# D-414. A component test's DOM is there before its imports

**Decided (the owner, 2026-12-15).** "New message › finds a person by the plain letters of a Turkish name" failed in CI
with the field reading `cagışık` (#1791): the `clear` between `cag` and `ışık` had emptied the field but not React's
state. `react-dom` decides when it is imported whether a DOM exists, and a component test registered its DOM in
`beforeAll` (`apps/web/src/testing/dom.ts`), after its imports. So every component test ran React on the path of a
browser with no `input` event (Internet Explorer 9), where a text field's change is noticed only on a key or a
selection change: a value changed with no key (`user-event`'s `clear`, a paste, `fireEvent.input`) never reached
`onChange`, and the next render for any reason drew the old value back. In CI that render was the dialog's minute,
read from the wall clock: the failing test started at 07:53:59.86 and ended at 07:54:00.09. Measured: the same file
with the DOM registered before `react-dom` is imported calls `onChange` with `""` on `clear`; registered after, it does
not, and a forced render restores the old value. `@floating-ui/react-dom` decides the same way and ran its layout
effects as a no-op, so no popover was ever placed in a component test.

**What changed.** `apps/web/src/testing/dom-preload.ts`, a `bunfig.toml` preload, registers the happy-dom DOM before the
file's imports for a file whose source has the line `installDom();` (`asksForDom`, `testing/dom-first.ts`), and for no
other file: the API, database and script suites still run with no DOM. `bun test --isolate`, which every run of the
repository uses, runs the preloads for each file in a global of its own with `Bun.main` naming the file.
`installDom()` takes the DOM away when the file ends, as before. The repository never runs without `--isolate`: such a run
runs the preloads once, for the first file, and the files after it share one another's modules, mocks and stores. Run that
way on 2026-12-23, the Projects folder failed 881 of 2,932 tests that pass with `--isolate` (#2180), so since then
`installDom()` registers no DOM itself: a file the preload gave none is refused, and says to run with `--isolate`.
`testing/dom-preload.test.tsx` makes a render between a `clear` and the next key on purpose,
and the mutation `component-dom-after-imports` removes the early registration. Four tests that leaned on the old path
now wait for what they assert: a split button's choice runs a task after its menu closes, as Radix does in a browser,
and the views bar's fake `ResizeObserver` calls back with entries, as a browser's does, now that the floating menu
observes too.

**Rejected.** A DOM preload for every file: it would put `window` in front of server code that feature-detects it,
which is why `dom.ts` registers per file. Registering at import of `dom.ts`: imports are evaluated in order, so
`@testing-library/react` (and with it `react-dom`) is evaluated before a `dom.ts` imported after it, and every one of
313 files would have to keep that import first. Mocking `react-dom` lazily: it replaces the library the tests are
meant to exercise. Avoiding `clear` in the test, or giving the dialog a fixed clock: either removes this one trigger and
leaves every other change without a key reaching React wrong, and any other render free to bring an old value back.
Making every file pass without `--isolate` (what #2180 first asked for): React would still be imported once for all of
them, before any DOM but the first file's, and every store and mock of every module would need a reset of its own.

**Cost of reversing.** Delete the preload line and the file, and the guard test and its mutation. Component tests go
back to React's path for a browser without an `input` event; the four tests' waits stay valid either way.
