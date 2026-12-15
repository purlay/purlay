/**
 * A person, for tests that type, tab and press keys.
 *
 * `fireEvent` dispatches one event; a person produces a sequence — `keydown`,
 * `beforeinput`, `input`, `keyup`, focus moving, a pointer pressing and
 * releasing — and what React and Radix react to is the sequence, so a test types the
 * way a keyboard does. (`fireEvent.input` once set a value React never noticed: React
 * was imported before the DOM existed and listened for keys instead (D-414).)
 *
 * **`document` is passed explicitly**: `user-event` otherwise reads it from the
 * module scope, where this test DOM does not exist yet (`testing/dom.ts`). Called
 * per test, so it is the document of the file that is running.
 */
import userEvent from '@testing-library/user-event';

export const person = (): ReturnType<typeof userEvent.setup> => userEvent.setup({ document });
