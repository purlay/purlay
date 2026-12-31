/**
 * Sending mail (#81, D-138 §6), without a network: what the transport is built from — TLS required past
 * this machine, credentials decoded, the timeouts given — and the outbox, which starts a send without
 * waiting, says a failure by its purpose and code alone, and is waited for on shutdown.
 */
import { describe, expect, test } from 'bun:test';
import { aRecordingLogger } from '../testing/doubles';
import { aRelay } from '../testing/relay';
import { aClosedPort, aScriptedRelay } from '../testing/smtp-relay';
import { smtpUrlProblem } from './smtp-address';
import {
  checkRelay,
  letter,
  mailInFlight,
  outbox,
  codeOf,
  mayHaveBeenTaken,
  smtpMailer,
  transportOptions,
  type MailMessage,
} from './mail';
import { createMetricsRegistry } from './metrics';

const allow = { SMTP_ALLOW_PLAINTEXT: false };

describe('the transport', () => {
  test('smtps:// is TLS from the start, on 465 unless said', () => {
    expect(transportOptions({ ...allow, SMTP_URL: 'smtps://mail.example.com' })).toMatchObject({
      host: 'mail.example.com',
      port: 465,
      secure: true,
      requireTLS: false,
    });
  });

  test('smtp:// past this machine must upgrade, on 587 unless said — unless the link is private', () => {
    expect(transportOptions({ ...allow, SMTP_URL: 'smtp://mail.example.com' })).toMatchObject({
      port: 587,
      secure: false,
      requireTLS: true,
    });
    expect(
      transportOptions({ SMTP_ALLOW_PLAINTEXT: true, SMTP_URL: 'smtp://mail.internal:25' }),
    ).toMatchObject({ port: 25, requireTLS: false });
  });

  test('a relay on this machine need not upgrade', () => {
    for (const SMTP_URL of ['smtp://localhost:25', 'smtp://127.0.0.1:25', 'smtp://[::1]:25']) {
      expect(transportOptions({ ...allow, SMTP_URL }).requireTLS).toBe(false);
    }
    expect(transportOptions({ ...allow, SMTP_URL: 'smtp://[::1]:25' }).host).toBe('::1');
  });

  test('credentials are the URL’s, decoded; none is no auth at all; the timeouts are given', () => {
    const options = transportOptions({
      ...allow,
      SMTP_URL: 'smtps://purlay%40example.com:p%40ss%2Fword@mail.example.com',
    });
    expect(options.auth).toEqual({ user: 'purlay@example.com', pass: 'p@ss/word' });
    expect(
      transportOptions({ ...allow, SMTP_URL: 'smtps://mail.example.com' }).auth,
    ).toBeUndefined();
    expect(options.connectionTimeout).toBeGreaterThan(0);
    expect(options.socketTimeout).toBeGreaterThan(0);
  });
});

describe('the outbox', () => {
  const letter_: MailMessage = {
    to: 'alice@example.test',
    subject: 'Your sign-in link',
    text: 'https://purlay.test/sign-in/email#secret-token',
    html: '<p>https://purlay.test/sign-in/email#secret-token</p>',
  };

  test('flush waits for a receipt, and receipt persistence failure never relabels an accepted message', async () => {
    const { log, lines } = aRecordingLogger();
    const box = outbox(() => Promise.resolve(), log);
    let accepted = false;
    box.post(letter_, 'invitation', (receipt) => {
      accepted = receipt.accepted;
      return Promise.reject(new Error('private database error'));
    });
    await box.flush();
    expect(accepted).toBe(true);
    expect(lines.map((line) => line['msg'])).toEqual([
      'mail sent',
      'mail receipt could not be recorded',
    ]);
    expect(JSON.stringify(lines)).not.toContain('private database error');
    const refused = outbox(
      () => Promise.reject(Object.assign(new Error('private SMTP error'), { code: 'EAUTH' })),
      log,
    );
    refused.post(letter_, 'invitation', (receipt) => {
      expect(receipt).toEqual({ accepted: false, code: 'EAUTH' });
      return Promise.resolve();
    });
    await refused.flush();
  });

  test('starts a send and returns; flush waits for it', async () => {
    const { log } = aRecordingLogger();
    let release: () => void = () => undefined;
    const sent: MailMessage[] = [];
    const box = outbox(
      (message) =>
        new Promise<void>((resolve) => {
          sent.push(message);
          release = resolve;
        }),
      log,
    );
    box.post(letter_, 'sign-in');
    expect(sent).toEqual([letter_]);
    let flushed = false;
    const flushing = box.flush().then(() => {
      flushed = true;
    });
    await Promise.resolve();
    expect(flushed).toBe(false);
    release();
    await flushing;
    expect(flushed).toBe(true);
  });

  test('a failure is said by its purpose and the relay’s code — never to whom, never what it said', async () => {
    const { log, lines } = aRecordingLogger();
    const box = outbox(
      () =>
        Promise.reject(
          Object.assign(new Error('550 5.1.1 <alice@example.test>: user unknown'), {
            code: 'EENVELOPE',
          }),
        ),
      log,
    );
    box.post(letter_, 'sign-in');
    await box.flush();
    expect(lines.map((line) => [line['msg'], line['purpose'], line['reason']])).toEqual([
      ['mail could not be sent', 'sign-in', 'EENVELOPE'],
    ]);
    const written = JSON.stringify(lines);
    expect(written).not.toContain('alice@example.test');
    expect(written).not.toContain('secret-token');
  });

  /** Counted in the ledger every relay's outbox shares, so a relay replaced since the start still counts (D-221). */
  test('a letter the relay did not take is counted once, whichever relay it went through; one it took is not', async () => {
    const { log } = aRecordingLogger();
    const registry = createMetricsRegistry();
    const mailFailures = registry.counter('purlay_mail_failures_total', 'F.', ['module']);
    const sends = mailInFlight(log, mailFailures);
    const refused = (): Promise<void> => Promise.reject(new Error('421 try later'));
    const first = outbox(refused, log, sends);
    const second = outbox(refused, log, sends);
    const working = outbox(() => Promise.resolve(), log, sends);
    first.post(letter_, 'sign-in');
    second.post(letter_, 'invitation');
    working.post(letter_, 'sign-in');
    await sends.flush(1_000);
    // Every letter this process posts is the core's.
    expect(registry.families()[0]?.samples.map((sample) => [sample.labels, sample.value])).toEqual([
      [{ module: 'core' }, 2],
    ]);
  });

  test('flush waits no longer than its bound, and says how many it left', async () => {
    const { log, lines } = aRecordingLogger();
    const box = outbox(() => new Promise<void>(() => undefined), log);
    box.post(letter_, 'sign-in');
    await box.flush(5);
    expect(lines.map((line) => [line['msg'], line['sending']])).toEqual([
      ['mail left at shutdown', 1],
    ]);
  });

  test('a flush with nothing out says nothing', async () => {
    const { log, lines } = aRecordingLogger();
    await outbox(() => Promise.resolve(), log).flush(5);
    expect(lines).toEqual([]);
  });
});

describe('what the relay is handed', () => {
  test('the envelope names the one recipient, from MAIL_FROM', () => {
    const message: MailMessage = {
      to: 'a@example.test',
      subject: 's',
      text: 't',
      html: '<p>t</p>',
    };
    expect(letter(message, 'Purlay <no-reply@purlay.test>')).toEqual({
      ...message,
      from: 'Purlay <no-reply@purlay.test>',
      envelope: { from: 'Purlay <no-reply@purlay.test>', to: ['a@example.test'] },
    });
  });
});

describe('the relay, checked at start', () => {
  test('answering is said; not answering is an error, by its code alone', async () => {
    const answering = aRecordingLogger();
    await checkRelay(
      { send: () => Promise.resolve(), verify: () => Promise.resolve(), close: () => undefined },
      answering.log,
    );
    expect(answering.lines.map((line) => line['msg'])).toEqual(['mail relay answers']);

    const silent = aRecordingLogger();
    await checkRelay(
      {
        send: () => Promise.resolve(),
        verify: () =>
          Promise.reject(
            Object.assign(new Error('535 auth failed for purlay@example.com'), { code: 'EAUTH' }),
          ),
        close: () => undefined,
      },
      silent.log,
    );
    expect(silent.lines.map((line) => [line['level'], line['reason']])).toEqual([
      ['error', 'EAUTH'],
    ]);
    expect(JSON.stringify(silent.lines)).not.toContain('purlay@example.com');
  });
});

describe('the relay, spoken to', () => {
  const settings = (port: number): Parameters<typeof smtpMailer>[0] => ({
    SMTP_URL: `smtp://127.0.0.1:${String(port)}`,
    MAIL_FROM: 'Purlay <no-reply@purlay.test>',
    SMTP_ALLOW_PLAINTEXT: false,
  });

  test('a message goes to its one recipient, from MAIL_FROM, and the relay is asked nothing else', async () => {
    const relay = aRelay();
    try {
      await smtpMailer(settings(relay.port)).send({
        to: 'a@example.test',
        subject: 'Your sign-in link',
        text: 'words',
        html: '<p>words</p>',
      });
      expect(relay.commands.filter((line) => /^(MAIL|RCPT)/i.test(line))).toEqual([
        'MAIL FROM:<no-reply@purlay.test>',
        'RCPT TO:<a@example.test>',
      ]);
    } finally {
      relay.stop();
    }
  });

  test('a letter handed over after the transport was let go is still sent: it holds no connection', async () => {
    // What a relay the settings replaced relies on (D-179 §4.9): work that started on it may post after
    // it was closed. True of nodemailer's unpooled transport, which connects for each letter; a pooled
    // one would refuse — this fails first if the transport is ever pooled.
    const relay = aRelay();
    try {
      const mailer = smtpMailer(settings(relay.port));
      mailer.close();
      await mailer.send({
        to: 'late@example.test',
        subject: 'Your sign-in link',
        text: 'words',
        html: '<p>words</p>',
      });
      expect(relay.commands.filter((line) => /^RCPT/i.test(line))).toEqual([
        'RCPT TO:<late@example.test>',
      ]);
    } finally {
      relay.stop();
    }
  });

  const letterTo = { to: 'a@example.test', subject: 's', text: 't', html: '<p>t</p>' };
  const listening = (): {
    readonly report: (error: unknown) => Promise<void>;
    readonly said: string[];
  } => {
    const said: string[] = [];
    return {
      said,
      report: (error): Promise<void> => {
        said.push(error === null ? 'taken' : codeOf(error));
        return Promise.resolve();
      },
    };
  };

  test('each letter is reported as the relay took it: accepted, or the error it failed with', async () => {
    const { report, said } = listening();
    const accepting = aRelay();
    const closed = await aClosedPort();
    try {
      await smtpMailer(settings(accepting.port), report).send(letterTo);
      const failed = smtpMailer(settings(closed), report).send(letterTo);
      expect(
        await failed.then(
          () => 'sent',
          () => 'refused',
        ),
      ).toBe('refused');
      expect(said[0]).toBe('taken');
      expect(said).toHaveLength(2);
      expect(said[1]).not.toBe('taken');
    } finally {
      accepting.stop();
    }
  });

  const failureOf = async (port: number): Promise<unknown> => {
    try {
      await smtpMailer(settings(port)).send(letterTo);
    } catch (error) {
      return error;
    }
    throw new Error('the letter was sent');
  };

  test('a letter the relay refused, or that never reached one, was not taken', async () => {
    expect(mayHaveBeenTaken(await failureOf(await aClosedPort()))).toBe(false);
    for (const script of [
      { greeting: '554 5.3.2 not today' },
      { mailFrom: (): string => '550 5.7.1 relaying denied' },
      { rcptTo: (): string => '451 4.7.1 try again later' },
      { afterData: '452 4.3.1 no room' },
    ]) {
      const relay = await aScriptedRelay(script);
      try {
        expect(mayHaveBeenTaken(await failureOf(relay.port))).toBe(false);
      } finally {
        await relay.stop();
      }
    }
    // The time a connection takes to be set up, as nodemailer says it had run out.
    expect(mayHaveBeenTaken({ code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT' })).toBe(false);
  });

  test('a relay that goes away with the letter in hand may have taken it', async () => {
    // The letter comes in as many pieces as the network likes: read to its final dot.
    let words: string | null = null;
    const relay = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        open: (socket) => {
          socket.write('220 relay.test ready\r\n');
        },
        data: (socket, chunk) => {
          const said = chunk.toString();
          if (words !== null) {
            words += said;
            if (words.endsWith('\r\n.\r\n')) socket.end();
            return;
          }
          if (said.startsWith('DATA')) words = '';
          socket.write(words === null ? '250 ok\r\n' : '354 go on\r\n');
        },
      },
    });
    try {
      expect(mayHaveBeenTaken(await failureOf(relay.port))).toBe(true);
    } finally {
      relay.stop(true);
    }
    expect(mayHaveBeenTaken({ code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' })).toBe(true);
    expect(mayHaveBeenTaken(null)).toBe(true);
  });

  test('a relay that fails the check is reported; a silenced one says nothing more', async () => {
    const { report, said } = listening();
    const mailer = smtpMailer(settings(await aClosedPort()), report);
    await mailer.verify().catch(() => undefined);
    expect(said).toHaveLength(1);
    mailer.silence?.();
    await mailer.send(letterTo).catch(() => undefined);
    expect(said).toHaveLength(1);
  });

  test('a relay that answers is said to; one that refuses fails the check', async () => {
    const answering = aRelay();
    const refusing = aRelay('554 no service here');
    try {
      await smtpMailer(settings(answering.port)).verify();
      expect(answering.commands[0]).toMatch(/^EHLO /);
      expect(
        await smtpMailer(settings(refusing.port))
          .verify()
          .then(
            () => 'answered',
            () => 'refused',
          ),
      ).toBe('refused');
    } finally {
      answering.stop();
      refusing.stop();
    }
  });
});

describe('an SMTP address the transport can be built from (D-179 §6)', () => {
  test('is refused, with a reason and never the value, when a password character is not escaped or the address is incomplete', () => {
    for (const [address, reason] of [
      ['smtp://u:pa#ss@mail.example.com', 'written %23, %2F, %3F'],
      ['smtp://u:pa/ss@mail.example.com', 'written %23, %2F, %3F'],
      ['smtp://u:pa?ss@mail.example.com', 'written %23, %2F, %3F'],
      ['smtps://u:pa%zzss@mail.example.com', 'escape'],
      ['smtps://%zz:pass@mail.example.com', 'escape'],
      ['smtps://:pass@mail.example.com', 'user and password'],
      ['smtps://user@mail.example.com', 'user and password'],
      ['smtps://user:@mail.example.com', 'user and password'],
      ['smtp://', 'host'],
      ['smtp:///nothing', 'host'],
      ['smtp://mail.example.com/path', 'path, query or fragment'],
      ['https://mail.example.com', 'smtp:// or smtps://'],
      ['not an address', 'smtp:// or smtps://'],
    ] as const) {
      const problem = smtpUrlProblem(address);
      expect({ address, problem, says: problem?.includes(reason) }).toMatchObject({
        address,
        says: true,
      });
      // The reason is the rule broken, never a piece of what was given.
      expect(problem).not.toContain('mail.example.com');
      expect(problem).not.toContain('%zz');
      expect(problem).not.toContain(address);
    }
  });

  test('is accepted when every character is escaped as the URL needs, and builds the transport it says', () => {
    for (const address of [
      'smtps://u%40x.com:pa%23s%2Fs%3F@mail.example.com:465',
      'smtp://mail.example.com',
      'smtp://127.0.0.1:2525',
      'smtp://[::1]:25',
    ]) {
      expect({ address, problem: smtpUrlProblem(address) }).toEqual({
        address,
        problem: undefined,
      });
      expect(() =>
        transportOptions({ SMTP_URL: address, SMTP_ALLOW_PLAINTEXT: false }),
      ).not.toThrow();
    }
    expect(
      transportOptions({
        SMTP_URL: 'smtps://u%40x.com:pa%23s%2Fs%3F@mail.example.com:465',
        SMTP_ALLOW_PLAINTEXT: false,
      }).auth,
    ).toEqual({ user: 'u@x.com', pass: 'pa#s/s?' });
  });
});
