/** A test's hold on GitHub's calls: what comes first is said by a promise, never by a clock. */

/** Each call is named `METHOD /path`: held before it reaches GitHub, and after GitHub answered it. */
export interface GitHubHold {
  before?: (call: string) => Promise<void>;
  after?: (call: string) => Promise<void>;
}

/**
 * A hold that lets `count` calls named `name` through only once all of them have come, each the first of its request: the
 * requests are all past what they do before that call when any goes on.
 */
export const meetingAt = (name: string, count: number): NonNullable<GitHubHold['before']> => {
  const met = Promise.withResolvers<undefined>();
  let come = 0;
  return async (call) => {
    if (call !== name) return;
    come += 1;
    if (come === count) met.resolve(undefined);
    await met.promise;
  };
};
