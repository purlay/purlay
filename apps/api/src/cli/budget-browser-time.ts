/**
 * When the trials against main have to end (`--until`), so that the verdict is given on the rounds there are and the job's own
 * limit does not cut them off with none (D-537).
 */
import type { Clock } from '../platform/clock';
import { optionOf } from './command-option';

/** The signal of `--until <seconds since 1970>`, or none without it. */
export const timeIsUpAt = (args: readonly string[], clock: Clock): AbortSignal | undefined => {
  const until = optionOf(args, '--until');
  if (until === undefined) return undefined;
  if (!/^\d+$/.test(until))
    throw new Error(`budget:browser --until takes seconds since 1970, got "${until}"`);
  const left = Number(until) * 1000 - clock.now().getTime();
  return left > 0 ? AbortSignal.timeout(left) : AbortSignal.abort();
};
