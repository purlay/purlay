/**
 * Whether letters are failing to leave (#3045): since when and why, in the one row of the server's checks, for every
 * process that sends. Written only as that changes. Neither an address, a subject nor the relay's words are kept.
 */
import { sql, type Executor } from '@purlay/db';
import type { ProbeReason, ServerMailStatus } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { Logger } from '../../platform/logging';
import { codeOf, type RelayReport } from '../../platform/mail';
import { isRelayFailure, relayFailureOf } from './probes';

/** A relay accepted a letter (`null`) or did not (`reason`); a refusal of one letter says nothing either way. */
export const noteRelayOutcome = async (
  executor: Executor,
  clock: Clock,
  reason: ProbeReason | null,
): Promise<void> => {
  if (reason === null) {
    await clearRelayFailure(executor);
    return;
  }
  if (!isRelayFailure(reason)) return;
  await executor
    .updateTable('server_operational_status')
    .set({
      // The first failure's moment stands; only the reason follows the relay.
      mail_failing_since: sql<Date>`coalesce(mail_failing_since, ${clock.now()})`,
      mail_failure_reason: reason,
    })
    .where('id', '=', true)
    .where(sql<boolean>`mail_failure_reason is distinct from ${reason}`)
    .execute();
};

/** Ends it: a letter went, or the relay was changed. */
export const clearRelayFailure = async (executor: Executor): Promise<void> => {
  await executor
    .updateTable('server_operational_status')
    .set({ mail_failing_since: null, mail_failure_reason: null })
    .where('id', '=', true)
    .where('mail_failing_since', 'is not', null)
    .execute();
};

export const readRelayFailure = async (
  executor: Executor,
): Promise<NonNullable<ServerMailStatus['failing']> | null> => {
  const row = await executor
    .selectFrom('server_operational_status')
    .select(['mail_failing_since', 'mail_failure_reason'])
    .where('id', '=', true)
    .executeTakeFirstOrThrow();
  return row.mail_failing_since === null || row.mail_failure_reason === null
    ? null
    : {
        since: row.mail_failing_since.toISOString(),
        // Written by `noteRelayOutcome` alone, from the closed set.
        reason: row.mail_failure_reason as ProbeReason,
      };
};

/** What the server's mailers report to: it keeps what it is told and never fails the letter it is told of. */
export const relayReport =
  (database: Executor, clock: Clock, log: Logger): RelayReport =>
  async (error): Promise<void> => {
    try {
      // A refusal of one letter is no news of the relay, and not an acceptance either.
      const reason = error === null ? null : relayFailureOf(error);
      if (error !== null && reason === null) return;
      await noteRelayOutcome(database, clock, reason);
    } catch (failure) {
      // The code alone: a database's words can quote what was written.
      log.error('mail state could not be recorded', { reason: codeOf(failure) });
    }
  };
