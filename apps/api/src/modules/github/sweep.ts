/**
 * The handshakes of trips to GitHub and back that were never brought back (D-246, D-461): past their ten minutes a
 * return finds nothing, so a sweep only keeps the table from growing. Bounded by the index on `expires_at`; idempotent,
 * as every job is (D-30). The scheduler runs it with the App's deliveries (`sweep:github-deliveries`).
 */
import type { Executor } from '@purlay/db';
import type { Clock } from '../../platform/clock';

export const sweepGitHubHandshakes = async (dependencies: {
  readonly database: Executor;
  readonly clock: Clock;
}): Promise<{ removed: number }> => {
  const trips = await dependencies.database
    .deleteFrom('github_app_handshakes')
    .where('expires_at', '<=', dependencies.clock.now())
    .executeTakeFirst();
  return { removed: Number(trips.numDeletedRows) };
};
