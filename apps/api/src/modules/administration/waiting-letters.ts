/**
 * The letter that accounts wait for approval (D-559), to each administrator of the server who wants it: soon after somebody
 * comes, then at most one an hour, with everybody who came since the one before and still waits.
 *
 * An administrator is taken in a transaction of their own, under their row's lock, and marked before the letter is sent: two
 * nodes at once send one letter. A relay that refuses it puts the mark back, so the next run tries again. A failure that may
 * have come after the relay took it leaves the mark, since one an hour is promised. Whom a letter told of is kept apart from
 * when it was tried, and written once the relay has it: after a try whose end nobody knows, as after a node that ended in the
 * middle of one, the next hour's letter holds the same people again.
 */
import { sql, type Executor, type RawBuilder, type Transaction } from '@purlay/db';
import { isOwnAddress, type ServerWaitingLetters } from '@purlay/types';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { composeLetter } from '../../platform/letter';
import type { Logger } from '../../platform/logging';
import { codeOf, mayHaveBeenTaken, type MailMessage, type SendMail } from '../../platform/mail';
import { accountMaySignIn } from '../../platform/may-sign-in';
import { atomicallyOn } from '../../platform/transactions';
import { readServerPreferences } from '../auth/admission';
import type { ServerAdminSession } from '../auth/server-administrator';
import { quotable } from '../workspaces/invitation-mail';
import { waitingAccounts } from './waiting-accounts';

/** People one letter names; the rest are counted. */
export const WAITING_NAMED_MAX = 10;

/**
 * How long an account is left out after it was made: its row says a time before the one it can be read at, so an account made
 * as a letter went would be in neither that letter nor the next.
 */
export const WAITING_SETTLES_MS = 60_000;

/** Where the console lists them. */
const WAITING_PAGE = '/server/users';

type LetterLocale = 'en' | 'tr';

interface WaitingPerson {
  readonly name: string;
  readonly email: string;
}

interface WaitingAccounts {
  /** Everybody the letter is about. */
  readonly count: number;
  /** The first of them, those who wait longest first. */
  readonly people: readonly WaitingPerson[];
}

const WORDS: Readonly<
  Record<
    LetterLocale,
    {
      readonly subject: (count: number) => string;
      readonly text: (count: number) => string;
      readonly who: string;
      readonly more: (count: number) => string;
      readonly button: string;
      readonly why: string;
    }
  >
> = {
  en: {
    subject: (count) =>
      count === 1
        ? 'An account is waiting for your approval on Purlay'
        : `${String(count)} accounts are waiting for your approval on Purlay`,
    text: (count) =>
      count === 1
        ? 'Somebody made an account on your Purlay server. They can enter nothing until an administrator approves them.'
        : `${String(count)} people made an account on your Purlay server. They can enter nothing until an administrator approves them.`,
    who: 'Waiting',
    more: (count) => `and ${String(count)} more`,
    button: 'Review accounts',
    why: 'You get this because you are an administrator of this server: at most one an hour, and none while nobody new waits. You can turn it off on the Users and administrators page of the server’s administration.',
  },
  tr: {
    subject: (count) =>
      count === 1
        ? 'Purlay’de bir hesap onayınızı bekliyor'
        : `Purlay’de ${String(count)} hesap onayınızı bekliyor`,
    text: (count) =>
      count === 1
        ? 'Purlay sunucunuzda bir kişi hesap açtı. Bir yönetici onaylayana kadar hiçbir yere giremez.'
        : `Purlay sunucunuzda ${String(count)} kişi hesap açtı. Bir yönetici onaylayana kadar hiçbir yere giremezler.`,
    who: 'Bekleyenler',
    more: (count) => `ve ${String(count)} kişi daha`,
    button: 'Hesapları incele',
    why: 'Bunu, bu sunucunun yöneticisi olduğunuz için alıyorsunuz: saatte en çok bir tane, yeni bekleyen yoksa hiç. Sunucu yönetiminin Kullanıcılar ve yöneticiler sayfasından kapatabilirsiniz.',
  },
};

const waitingLetter = (
  to: string,
  locale: LetterLocale,
  appUrl: string,
  { count, people }: WaitingAccounts,
): MailMessage => {
  const words = WORDS[locale];
  const more = count - people.length;
  return composeLetter({
    to,
    subject: words.subject(count),
    locale,
    blocks: [
      { kind: 'paragraph', text: words.text(count) },
      {
        kind: 'group',
        title: words.who,
        // The names are what strangers typed: as an invitation's letter quotes them, with no address in them to follow.
        items: people.map(({ name, email }) => ({ text: `${quotable(name, email)} (${email})` })),
        ...(more > 0 ? { more: words.more(more) } : {}),
      },
      { kind: 'button', label: words.button, url: `${appUrl}${WAITING_PAGE}` },
      { kind: 'note', text: words.why },
    ],
  });
};

/** Whether the administrator gets these letters, on until they turn them off, whether their address may be written to, and whether accounts wait on this server. */
export const readWaitingLetters = async (
  executor: Executor,
  admin: ServerAdminSession,
): Promise<Omit<ServerWaitingLetters, 'sendsMail'>> => {
  const own = await executor
    .selectFrom('users')
    .select(['waiting_letters', 'email_verified'])
    .where('id', '=', admin.userId)
    .executeTakeFirstOrThrow();
  const { requireAccountApproval } = await readServerPreferences(executor);
  return {
    on: own.waiting_letters,
    addressVerified: own.email_verified,
    applies: requireAccountApproval || (await waitingAccounts(executor)) > 0,
  };
};

export const chooseWaitingLetters = async (
  executor: Executor,
  admin: ServerAdminSession,
  on: boolean,
): Promise<void> => {
  await executor
    .updateTable('users')
    .set({ waiting_letters: on })
    .where('id', '=', admin.userId)
    .execute();
};

export interface WaitingLetterDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  /** The relay; absent where the server has none, and then nothing is mailed and nobody is marked. */
  readonly send: SendMail | undefined;
  readonly appUrl: string;
}

/** An administrator as they are now, who wants the letters, can be written to and was sent none within the hour. */
const letterIsDue = (now: Date): RawBuilder<boolean> => sql<boolean>`(
  users.is_server_admin and users.waiting_letters and users.email_verified and ${accountMaySignIn()}
  and (users.waiting_letter_at is null or users.waiting_letter_at <= ${new Date(now.getTime() - HOUR_MS)}))`;

const settledBy = (at: Date): Date => new Date(at.getTime() - WAITING_SETTLES_MS);

/** Who came since those the administrator was told of, and still waits. */
const waitingSince = async (
  transaction: Transaction,
  toldUntil: Date | null,
  now: Date,
): Promise<WaitingAccounts> => {
  let statement = transaction
    .selectFrom('users')
    .select(['display_name', 'email', sql<string>`count(*) over ()`.as('count')])
    .where('admission_state', '=', 'pending')
    .where('deleted_at', 'is', null)
    // Approved, a suspended one would still enter nothing: there is nothing to decide yet.
    .where('suspended_at', 'is', null)
    .where('created_at', '<=', settledBy(now));
  if (toldUntil !== null) statement = statement.where('created_at', '>', toldUntil);
  const rows = await statement
    .orderBy('created_at')
    .orderBy('id')
    .limit(WAITING_NAMED_MAX)
    .execute();
  return {
    count: Number(rows[0]?.count ?? 0),
    people: rows.map((row) => ({ name: row.display_name, email: row.email })),
  };
};

interface Taken {
  readonly letter: MailMessage;
  readonly before: Date | null;
}

/** One administrator's letter, marked; null where nothing is due to them now, or another node has them. */
const takeLetter = async (
  transaction: Transaction,
  now: Date,
  userId: string,
  appUrl: string,
): Promise<Taken | null> => {
  const admin = await transaction
    .selectFrom('users')
    .select(['email', 'locale', 'waiting_letter_at', 'waiting_told_until'])
    .where('id', '=', userId)
    .where(letterIsDue(now))
    .forNoKeyUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (admin === undefined || isOwnAddress(admin.email)) return null;
  const waiting = await waitingSince(transaction, admin.waiting_told_until, now);
  if (waiting.count === 0) return null;
  await transaction
    .updateTable('users')
    .set({ waiting_letter_at: now })
    .where('id', '=', userId)
    .execute();
  return {
    letter: waitingLetter(admin.email, admin.locale === 'tr' ? 'tr' : 'en', appUrl, waiting),
    before: admin.waiting_letter_at,
  };
};

/** Those the letter was about need not be told of again, unless somebody marked the administrator since. */
const noteTold = async (database: Executor, userId: string, now: Date): Promise<void> => {
  await database
    .updateTable('users')
    .set({ waiting_told_until: settledBy(now) })
    .where('id', '=', userId)
    .where('waiting_letter_at', '=', now)
    .execute();
};

/** Puts the mark back as it was, unless somebody marked the administrator since. */
const putBack = async (
  database: Executor,
  userId: string,
  now: Date,
  before: Date | null,
): Promise<void> => {
  await database
    .updateTable('users')
    .set({ waiting_letter_at: before })
    .where('id', '=', userId)
    .where('waiting_letter_at', '=', now)
    .execute();
};

export const mailWaitingAccounts = async ({
  database,
  clock,
  log,
  send,
  appUrl,
}: WaitingLetterDependencies): Promise<{ mailed: number; failed: number }> => {
  if (send === undefined) return { mailed: 0, failed: 0 };
  const now = clock.now();
  const administrators = await database
    .selectFrom('users')
    .select('id')
    .where(letterIsDue(now))
    .orderBy('id')
    .execute();
  let mailed = 0;
  let failed = 0;
  for (const { id } of administrators) {
    const taken = await atomicallyOn(database)(
      async (transaction) => await takeLetter(transaction, now, id, appUrl),
    );
    if (taken === null) continue;
    try {
      await send(taken.letter);
      await noteTold(database, id, now);
      mailed += 1;
    } catch (error) {
      failed += 1;
      const triedAtOnce = !mayHaveBeenTaken(error);
      if (triedAtOnce) await putBack(database, id, now, taken.before);
      // The relay's code alone: its words can quote the recipient back.
      log.warn('a letter about waiting accounts failed', {
        userId: id,
        reason: codeOf(error),
        triedAgain: triedAtOnce ? 'next run' : 'in an hour',
      });
    }
  }
  return { mailed, failed };
};
