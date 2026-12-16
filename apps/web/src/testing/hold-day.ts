/**
 * The day a test file's fixtures are dated from, held on the clock the screens read it from (`useToday`): at its noon, twelve
 * hours from either midnight, from before each test until after it. Without it a run that crosses midnight between loading the
 * file and running a test judges the fixtures on the next day (#1817). Called once at the top of a file, as `installDom()` is.
 * A test that runs the page's time itself (`jest.useFakeTimers`) sets its own.
 */
import { afterEach, beforeEach, setSystemTime } from 'bun:test';

export const holdDay = (day: string): void => {
  beforeEach(() => {
    setSystemTime(new Date(`${day}T12:00:00.000Z`));
  });
  afterEach(() => {
    setSystemTime();
  });
};
