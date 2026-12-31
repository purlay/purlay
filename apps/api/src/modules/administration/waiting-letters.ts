/**
 * The letter that accounts wait for approval (D-559), to each administrator of the server who wants it: soon after somebody
 * comes, then at most one an hour, with everybody who came since the one before and still waits.
 *
 * An administrator is taken in a transaction of their own, under their row's lock, and marked before the letter is sent: two
 * nodes at once send one letter. A relay that refuses it puts the mark back, so the next run tries again. A failure that may
 * have come after the relay took it leaves the mark, since one an hour is promised: where it was not taken after all, as where
 * a node ends between the two, those people are left out of the letters, and the console still shows them.
 */
import { sql, type Executor, type RawBuilder, type Transaction } from '@purlay/db';
import { isOwnAddress, type ServerWaitingLetters } from '@purlay/types';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { composeLetter } from '../../platform/letter';
import type { Logger } from '../../platform/logging';
import { codeOf, mayHaveBeenTaken, type MailMessage, type SendMail } from '../../platform/mail';
import { accountMaySignIn } from '../../platform/may-sign-in';
import { tokenDigest } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { readServerPreferences } from '../auth/admission';
import type { ServerAdminSession } from '../auth/server-administrator';
import { quotable } from '../workspaces/invitation-mail';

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

/** An account that waits for an administrator, of the table or alias named. */
const waits = (users: string): RawBuilder<boolean> => sql<boolean>`(
  ${sql.ref(`${users}.admission_state`)} = 'pending' and ${sql.ref(`${users}.deleted_at`)} is null
  and ${sql.ref(`${users}.suspended_at`)} is null)`;

/** Whether the administrator gets these letters, on until they turn them off, whether their address may be written to, and whether accounts wait on this server. */
export const readWaitingLetters = async (
  executor: Executor,
  admin: ServerAdminSession,
): Promise<Omit<ServerWaitingLetters, 'sendsMail'>> => {
  const own = await executor
    .selectFrom('users')
    .select((eb) => [
      'waiting_letters',
      'email_verified',
      eb
        .exists(eb.selectFrom('users as waiting').select('waiting.id').where(waits('waiting')))
        .as('waits'),
    ])
    .where('id', '=', admin.userId)
    .executeTakeFirstOrThrow();
  const { requireAccountApproval } = await readServerPreferences(executor);
  return {
    on: own.waiting_letters,
    addressVerified: own.email_verified,
    applies: requireAccountApproval || Boolean(own.waits),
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

/** Who came since the letter before and still waits. */
const waitingSince = async (
  transaction: Transaction,
  before: Date | null,
  now: Date,
): Promise<WaitingAccounts> => {
  let statement = transaction
    .selectFrom('users')
    .select(['display_name', 'email', sql<string>`count(*) over ()`.as('count')])
    .where(waits('users'))
    .where('created_at', '<=', settledBy(now));
  if (before !== null) statement = statement.where('created_at', '>', settledBy(before));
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

/**
 * The letter's `Message-ID`: the same for all that is sent to the administrator after one mark, so that a letter sent again
 * reads as the copy it is (as in D-297). The host is the server's own.
 */
const messageIdFor = async (
  userId: string,
  before: Date | null,
  appUrl: string,
): Promise<string> => {
  const digest = await tokenDigest(`${userId},${before?.toISOString() ?? 'none'}`);
  return `<waiting-${digest.slice(0, 32)}@${new URL(appUrl).hostname}>`;
};

/** One administrator's letter, marked; null where nothing is due to them now, or another node has them. */
const takeLetter = async (
  transaction: Transaction,
  now: Date,
  userId: string,
  appUrl: string,
): Promise<Taken | null> => {
  const admin = await transaction
    .selectFrom('users')
    .select(['email', 'locale', 'waiting_letter_at'])
    .where('id', '=', userId)
    .where(letterIsDue(now))
    .forNoKeyUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (admin === undefined || isOwnAddress(admin.email)) return null;
  const waiting = await waitingSince(transaction, admin.waiting_letter_at, now);
  if (waiting.count === 0) return null;
  await transaction
    .updateTable('users')
    .set({ waiting_letter_at: now })
    .where('id', '=', userId)
    .execute();
  return {
    letter: {
      ...waitingLetter(admin.email, admin.locale === 'tr' ? 'tr' : 'en', appUrl, waiting),
      messageId: await messageIdFor(userId, admin.waiting_letter_at, appUrl),
    },
    before: admin.waiting_letter_at,
  };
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
      mailed += 1;
    } catch (error) {
      failed += 1;
      const sentAgain = !mayHaveBeenTaken(error);
      if (sentAgain) await putBack(database, id, now, taken.before);
      // The relay's code alone: its words can quote the recipient back.
      log.warn('a letter about waiting accounts failed', {
        userId: id,
        reason: codeOf(error),
        sentAgain,
      });
    }
  }
  return { mailed, failed };
};
