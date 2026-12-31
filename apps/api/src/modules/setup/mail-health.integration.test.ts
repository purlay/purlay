/**
 * What the server keeps of letters failing to leave (#3045): one row, since when and why, written only as that
 * changes, and nothing of whom a letter was for.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { Clock } from '../../platform/clock';
import { DEVELOPMENT_ENCRYPTION_KEY } from '../../platform/config';
import { credentialCipher } from '../../platform/crypto';
import { createLogger } from '../../platform/logging';
import { smtpMailer } from '../../platform/mail';
import { aScriptedRelay } from '../../testing/smtp-relay';
import { noteRelayOutcome, readRelayFailure, relayReport } from './mail-health';
import { saveSettings } from './settings';

let clone: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
  db = clone.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`update server_operational_status set mail_failing_since = null, mail_failure_reason = null`.execute(
    db,
  );
});

const FIRST = new Date('2026-12-30T21:42:00.000Z');
const LATER = new Date('2026-12-31T08:00:00.000Z');
const at = (when: Date): Clock => ({ now: () => when });

/** Which version of the one row this is: a statement that writes it makes another. */
const written = async (): Promise<string> =>
  (await sql<{ xmin: string }>`select xmin::text from server_operational_status`.execute(db))
    .rows[0]!.xmin;

describe('integration — letters that fail to leave', () => {
  test('a server that has had no failure has nothing to say', async () => {
    expect(await readRelayFailure(db)).toBeNull();
  });

  test('the first failure says since when and why; the next ones write nothing', async () => {
    await noteRelayOutcome(db, at(FIRST), 'auth-failed');
    const version = await written();
    await noteRelayOutcome(db, at(LATER), 'auth-failed');
    expect(await written()).toBe(version);
    expect(await readRelayFailure(db)).toEqual({
      since: FIRST.toISOString(),
      reason: 'auth-failed',
    });
  });

  test('another reason is said, since the first failure still', async () => {
    await noteRelayOutcome(db, at(FIRST), 'auth-failed');
    await noteRelayOutcome(db, at(LATER), 'unreachable');
    expect(await readRelayFailure(db)).toEqual({
      since: FIRST.toISOString(),
      reason: 'unreachable',
    });
  });

  test('an accepted letter ends it, and one accepted while all is well writes nothing', async () => {
    const version = await written();
    await noteRelayOutcome(db, at(FIRST), null);
    expect(await written()).toBe(version);
    await noteRelayOutcome(db, at(FIRST), 'tls-failed');
    await noteRelayOutcome(db, at(LATER), null);
    expect(await readRelayFailure(db)).toBeNull();
  });

  test('a refusal of one address or one letter neither begins nor ends it', async () => {
    await noteRelayOutcome(db, at(FIRST), 'recipient-refused');
    await noteRelayOutcome(db, at(FIRST), 'message-refused');
    expect(await readRelayFailure(db)).toBeNull();
    await noteRelayOutcome(db, at(FIRST), 'sender-refused');
    await noteRelayOutcome(db, at(LATER), 'recipient-refused');
    expect(await readRelayFailure(db)).toEqual({
      since: FIRST.toISOString(),
      reason: 'sender-refused',
    });
  });

  test('a changed relay ends it; another setting does not', async () => {
    const cipher = credentialCipher(DEVELOPMENT_ENCRYPTION_KEY);
    await noteRelayOutcome(db, at(FIRST), 'auth-failed');
    await saveSettings(db, cipher, at(LATER), { signUp: 'invite-only' });
    expect(await readRelayFailure(db)).not.toBeNull();
    await saveSettings(db, cipher, at(LATER), {
      smtp: {
        smtpUrl: 'smtps://a:b@relay.example',
        from: 'x@relay.example',
        allowPlaintext: false,
      },
    });
    expect(await readRelayFailure(db)).toBeNull();
  });

  test('a report that cannot be kept is logged, and never fails the letter', async () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'debug', write: (line) => lines.push(line) });
    const report = relayReport(
      {
        updateTable: () => {
          throw new Error('the database is gone: ada@example.test');
        },
      } as unknown as Executor,
      at(FIRST),
      log,
    );
    await report(Object.assign(new Error('refused'), { code: 'EAUTH' }));
    expect(lines.join('')).toContain('mail state could not be recorded');
    expect(lines.join('')).not.toContain('ada@example.test');
  });

  test('a relay that refuses one recipient says nothing; one that refuses the sender does, without a word of the letter', async () => {
    const recipient = await aScriptedRelay({ rcptTo: () => '550 5.1.1 no such user' });
    const sender = await aScriptedRelay({ mailFrom: () => '550 5.7.1 not yours to send as' });
    const send = async (port: number): Promise<void> => {
      const mailer = smtpMailer(
        {
          SMTP_URL: `smtp://127.0.0.1:${String(port)}`,
          MAIL_FROM: 'x@relay.example',
          SMTP_ALLOW_PLAINTEXT: true,
        },
        relayReport(db, at(FIRST), createLogger({ level: 'error', write: () => undefined })),
      );
      await mailer
        .send({ to: 'ada@example.test', subject: 'secret plans', text: 't', html: '<p>t</p>' })
        .catch(() => undefined);
      mailer.close();
    };
    try {
      await send(recipient.port);
      expect(await readRelayFailure(db)).toBeNull();
      await send(sender.port);
      expect(await readRelayFailure(db)).toEqual({
        since: FIRST.toISOString(),
        reason: 'sender-refused',
      });
      const kept = await sql`select * from server_operational_status`.execute(db);
      expect(JSON.stringify(kept.rows)).not.toMatch(/ada@|secret plans|not yours/);
    } finally {
      await recipient.stop();
      await sender.stop();
    }
  });
});
