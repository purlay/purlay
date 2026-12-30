/**
 * A mark on the browser's history entry: something is open on this step of the page, at the address the page already has.
 *
 * What opens over a screen and has no address of its own takes a step this way, so Back closes it, and a reload or Forward
 * finds the mark again. Closed any other way, what opened it steps back over the step, so none is left behind. An entry the
 * router makes carries no mark.
 */
const entryState = (): Record<string, unknown> => {
  const value: unknown = window.history.state;
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
};

export interface StepMark {
  /** What is open on the current entry, or null. */
  readonly read: () => string | null;
  /** Takes a step: a new entry at the same address, with something open on it. */
  readonly step: (value: string) => void;
  /** Something else is open on the current entry now. */
  readonly rename: (value: string) => void;
  /** Nothing is, and the entry stays. */
  readonly clear: () => void;
}

export const stepMark = (name: string): StepMark => ({
  read: (): string | null => {
    const value = entryState()[name];
    return typeof value === 'string' ? value : null;
  },
  step: (value): void => {
    window.history.pushState({ ...entryState(), [name]: value }, '');
  },
  rename: (value): void => {
    window.history.replaceState({ ...entryState(), [name]: value }, '');
  },
  clear: (): void => {
    const rest = Object.entries(entryState()).filter(([key]) => key !== name);
    window.history.replaceState(Object.fromEntries(rest), '');
  },
});
