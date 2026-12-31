/**
 * What a person is told of a wait at a door that asks for a password or a code (D-179 §4, D-544): too many wrong ones, or more people
 * signing in at once than the server weighs, which is nobody's mistake and over in seconds (D-551).
 */
import { MANY_SIGNING_IN } from '@purlay/types';
import type { CountKey } from '../../i18n/types';
import { toldWait, UNSAID_WAIT_SECONDS, waitMinutes, type ToldWait } from '../../lib/wait-minutes';

const WORDS = {
  attempts: { seconds: 'signIn.password.tooManySeconds', minutes: 'signIn.password.tooMany' },
  codes: { seconds: 'signIn.code.lockedSeconds', minutes: 'signIn.code.locked' },
  line: { seconds: 'signIn.lineFullSeconds', minutes: 'signIn.lineFull' },
} as const satisfies Record<string, Record<ToldWait['unit'], CountKey>>;

/** What is waited for. */
export type WaitedFor = keyof typeof WORDS;

export interface WaitWords {
  readonly key: CountKey;
  readonly count: number;
}

interface Refusal {
  readonly reason: string | null;
  readonly retryAfter: number | null;
}

/** What a `429` of a password route is about. */
export const waitedFor = ({ reason }: Pick<Refusal, 'reason'>): 'attempts' | 'line' =>
  reason === MANY_SIGNING_IN ? 'line' : 'attempts';

/** The words of a wait that is counted down. */
export const waitWords = (what: WaitedFor, { unit, count }: ToldWait): WaitWords => ({
  key: WORDS[what][unit],
  count,
});

/** The words of a wait said once: the full line's own, or `tooMany`, a screen's words for its limit in whole minutes. */
export const refusedWait = (refusal: Refusal, tooMany: CountKey): WaitWords =>
  waitedFor(refusal) === 'line'
    ? waitWords('line', toldWait(refusal.retryAfter ?? UNSAID_WAIT_SECONDS))
    : { key: tooMany, count: waitMinutes(refusal.retryAfter) };
