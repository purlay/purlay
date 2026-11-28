/**
 * How long a refused person is told to wait: `Retry-After`'s seconds as whole minutes, never fewer than one.
 * A refusal that carried no wait is told a minute — the shortest a person can be asked to wait in words.
 */
export const waitMinutes = (retryAfterSeconds: number | null): number =>
  Math.max(1, Math.ceil((retryAfterSeconds ?? 60) / 60));
