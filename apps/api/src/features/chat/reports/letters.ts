/**
 * The letter that reports are waiting (D-479), to everybody who may decide on them: whoever runs the workspace, and the
 * server's administrators, who may be in no workspace and have no inbox for it. The first leaves within a quarter hour of a
 * report; after that one a day while any waits. It says how many and where, never about whom, by whom or what words.
 *
 * A person is taken in a transaction of their own, under their row's lock, and marked before the letter is sent: two runs at
 * once send one letter, and a relay that refuses puts the mark back so that the next run tries again.
 */
import { sql } from '@purlay/db';
import { REPORT_OVERDUE_HOURS, type PushLocale } from '@purlay/types';
import { quotable } from '../../../modules/workspaces/invitation-mail';
import { DAY_MS, HOUR_MS, type Clock } from '../../../platform/clock';
import { composeLetter } from '../../../platform/letter';
import type { Logger } from '../../../platform/logging';
import type { MailMessage, SendMail } from '../../../platform/mail';
import { atomicallyOn } from '../../../platform/transactions';
import type { ChatDb, ChatTx } from '../schema';
import {
  existingWorkspace,
  inWorkspaceThat,
  openWorkspace,
} from '../../../platform/workspace-standing';

export interface ReportMailDependencies {
  readonly database: ChatDb;
  readonly clock: Clock;
  readonly log: Logger;
  /** The relay; absent where the server has none, and then nothing is mailed. */
  readonly send: SendMail | undefined;
  readonly appUrl: string;
}

/** People one run looks at: whoever is left waits a quarter of an hour. */
const PEOPLE_MAX = 500;

interface Waiting {
  readonly open: number;
  readonly overdue: number;
  /** The workspaces it is in, by name, for the person to open. */
  readonly workspaces: readonly string[];
}

const WORDS: Readonly<
  Record<
    PushLocale,
    {
      readonly subject: string;
      readonly open: (count: number) => string;
      readonly overdue: (count: number) => string;
      readonly where: string;
      readonly button: string;
      readonly why: string;
      readonly workspace: string;
    }
  >
> = {
  en: {
    subject: 'A report is waiting for you on Purlay',
    open: (count) =>
      count === 1
        ? 'One report of a message or a person is waiting for a decision.'
        : `${String(count)} reports of messages or people are waiting for a decision.`,
    overdue: (count) =>
      `${String(count)} of them ${count === 1 ? 'has' : 'have'} waited for more than ${String(REPORT_OVERDUE_HOURS)} hours.`,
    where: 'In:',
    button: 'Open Purlay',
    why: 'You get this because you run a workspace or this server. At most one a day while a report waits.',
    workspace: 'A workspace',
  },
  tr: {
    subject: 'Purlay’de sizi bekleyen bir şikâyet var',
    open: (count) => `Bir mesaj ya da kişi hakkında ${String(count)} şikâyet karar bekliyor.`,
    overdue: (count) =>
      `${String(count)} tanesi ${String(REPORT_OVERDUE_HOURS)} saatten uzun süredir bekliyor.`,
    where: 'Yer:',
    button: 'Purlay’i aç',
    why: 'Bunu, bir çalışma alanını ya da bu sunucuyu yönettiğiniz için alıyorsunuz. Karar bekleyen şikâyet oldukça günde en fazla bir tane.',
    workspace: 'Bir çalışma alanı',
  },
};

const reportLetter = (
  to: string,
  locale: PushLocale,
  appUrl: string,
  waiting: Waiting,
): MailMessage => {
  const words = WORDS[locale];
  const names = waiting.workspaces.map((name) => quotable(name, words.workspace)).join(', ');
  return composeLetter({
    to,
    subject: words.subject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.open(waiting.open) },
      ...(waiting.overdue === 0
        ? []
        : [{ kind: 'paragraph', text: words.overdue(waiting.overdue) } as const]),
      { kind: 'paragraph', text: `${words.where} ${names}` },
      { kind: 'button', label: words.button, url: appUrl },
      { kind: 'note', text: words.why },
    ],
  });
};

/** What waits for this person: an open report of a workspace they run, or of any where they run the server, none about them. */
const waitingFor = async (transaction: ChatTx, now: Date, userId: string): Promise<Waiting> => {
  const rows = await transaction
    .selectFrom('content_reports')
    .innerJoin('workspaces', 'workspaces.id', 'content_reports.workspace_id')
    .select((eb) => [
      'workspaces.name',
      eb.fn.countAll<string>().as('open'),
      eb.fn
        .countAll<string>()
        .filterWhere(
          'content_reports.created_at',
          '<',
          new Date(now.getTime() - REPORT_OVERDUE_HOURS * HOUR_MS),
        )
        .as('overdue'),
    ])
    .where('content_reports.closed_at', 'is', null)
    .where('content_reports.reported_user_id', '<>', userId)
    .where(existingWorkspace('workspaces'))
    .where((eb) =>
      eb.or([
        eb.exists(
          eb
            .selectFrom('users')
            .select('users.id')
            .where('users.id', '=', userId)
            .where('users.is_server_admin', '=', true),
        ),
        // The workspace's own people are not written about what they cannot open (D-569).
        eb.and([
          openWorkspace('workspaces'),
          eb.exists(
            eb
              .selectFrom('workspace_members')
              .select('workspace_members.user_id')
              .whereRef('workspace_members.workspace_id', '=', 'content_reports.workspace_id')
              .where('workspace_members.user_id', '=', userId)
              .where('workspace_members.access_kind', '=', 'member')
              .where('workspace_members.role', 'in', ['owner', 'admin']),
          ),
        ]),
      ]),
    )
    .groupBy(['workspaces.id', 'workspaces.name'])
    .orderBy('workspaces.name')
    .execute();
  return {
    open: rows.reduce((sum, row) => sum + Number(row.open), 0),
    overdue: rows.reduce((sum, row) => sum + Number(row.overdue), 0),
    workspaces: rows.map((row) => row.name),
  };
};

interface Taken {
  readonly letter: MailMessage;
  readonly before: Date | string | null;
}

/** One person's letter, marked; null where nothing is due to them now. */
const takeLetter = async (
  transaction: ChatTx,
  now: Date,
  userId: string,
  appUrl: string,
): Promise<Taken | null> => {
  const person = await transaction
    .selectFrom('users')
    .select(['email', 'locale'])
    .where('id', '=', userId)
    .where('email_verified', '=', true)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .forNoKeyUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (person === undefined) return null;
  const last = await transaction
    .selectFrom('report_letters')
    .select('mailed_at')
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (last !== undefined && new Date(last.mailed_at).getTime() > now.getTime() - DAY_MS) {
    return null;
  }
  const waiting = await waitingFor(transaction, now, userId);
  if (waiting.open === 0) return null;
  await transaction
    .insertInto('report_letters')
    .values({ user_id: userId, mailed_at: now })
    .onConflict((conflict) => conflict.column('user_id').doUpdateSet({ mailed_at: now }))
    .execute();
  return {
    letter: reportLetter(person.email, person.locale === 'tr' ? 'tr' : 'en', appUrl, waiting),
    before: last?.mailed_at ?? null,
  };
};

/** Puts the mark back as it was, so a letter that did not leave is tried again. */
const putBack = async (
  database: ChatDb,
  userId: string,
  before: Date | string | null,
): Promise<void> => {
  if (before === null) {
    await database.deleteFrom('report_letters').where('user_id', '=', userId).execute();
    return;
  }
  await database
    .updateTable('report_letters')
    .set({ mailed_at: before })
    .where('user_id', '=', userId)
    .execute();
};

export const mailReports = async ({
  database,
  clock,
  log,
  send,
  appUrl,
}: ReportMailDependencies): Promise<{ mailed: number; failed: number }> => {
  if (send === undefined) return { mailed: 0, failed: 0 };
  const now = clock.now();
  const due = new Date(now.getTime() - DAY_MS);
  const people = await sql<{ id: string }>`
    select person.id from users as person
    where person.email_verified and person.deleted_at is null and person.suspended_at is null
      and not exists (
        select 1 from report_letters as letter
        where letter.user_id = person.id and letter.mailed_at > ${due}
      )
      and exists (
        select 1 from content_reports as report
        where report.closed_at is null and report.reported_user_id <> person.id
          and (person.is_server_admin or exists (
            select 1 from workspace_members as member
            where member.workspace_id = report.workspace_id and member.user_id = person.id
              and member.access_kind = 'member' and member.role in ('owner', 'admin')
              and ${inWorkspaceThat(sql`member.workspace_id`, openWorkspace('workspaces'))}
          ))
      )
    order by person.id
    limit ${PEOPLE_MAX}
  `.execute(database);
  let mailed = 0;
  let failed = 0;
  for (const { id } of people.rows) {
    const taken = await atomicallyOn(database)(
      async (transaction) => await takeLetter(transaction, now, id, appUrl),
    );
    if (taken === null) continue;
    try {
      await send(taken.letter);
      mailed += 1;
    } catch (error) {
      failed += 1;
      await putBack(database, id, taken.before);
      log.warn('a letter about waiting reports was refused by the relay', { userId: id, error });
    }
  }
  return { mailed, failed };
};
