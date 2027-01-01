/** The two ends of a connection as the front's navigation log says them (#1368). */
import { describe, expect, test } from 'bun:test';
import { connectionEnds, endsIn } from './connection-ends';

const FRONT =
  'ESTAB 0 0 127.0.0.1:4173 127.0.0.1:53746 cubic wscale:7,7 rto:204 mss:32768 bytes_sent:8123 bytes_acked:8123 bytes_received:901 lastsnd:10004 lastrcv:10006 lastack:10004 rcv_space:33280';
const BROWSER =
  'ESTAB 6623 0 127.0.0.1:53746 127.0.0.1:4173 cubic bytes_sent:900 bytes_acked:901 bytes_received:8123 lastrcv:10004';

describe('the ends of a connection', () => {
  test('are told apart by the browser’s port, with counts alone', () => {
    const ends = endsIn(`${FRONT}\n${BROWSER}\n`, 53746, 4173);
    expect(ends).toEqual({
      browser: {
        state: 'ESTAB',
        unread: 6623,
        unacknowledged: 0,
        counters: { bytes_sent: 900, bytes_acked: 901, bytes_received: 8123, lastrcv: 10004 },
      },
      front: {
        state: 'ESTAB',
        unread: 0,
        unacknowledged: 0,
        counters: {
          bytes_sent: 8123,
          bytes_acked: 8123,
          bytes_received: 901,
          lastsnd: 10004,
          lastrcv: 10006,
          lastack: 10004,
        },
      },
    });
    expect(JSON.stringify(ends)).not.toContain('127.0.0.1');
  });

  test('may be one, when the other has gone, and none is nothing to say', () => {
    expect(endsIn(FRONT, 53746, 4173)).toMatchObject({ browser: null, front: { state: 'ESTAB' } });
    expect(endsIn('\n', 53746, 4173)).toBeNull();
    expect(endsIn(FRONT, 1, 4173)).toBeNull();
  });

  // The kernel gives one local port to several connections, each to another place.
  test('are those between the two ports, whatever else is open at the browser’s', () => {
    const elsewhere = [
      'ESTAB 9 0 10.1.0.4:53746 203.0.113.7:443 cubic bytes_received:14175',
      'ESTAB 9 0 127.0.0.1:5432 127.0.0.1:53746 cubic bytes_received:47527',
    ].join('\n');
    const own = endsIn(`${FRONT}\n${BROWSER}\n`, 53746, 4173);
    expect(endsIn(`${elsewhere}\n${FRONT}\n${BROWSER}\n`, 53746, 4173)).toEqual(own);
    expect(endsIn(`${FRONT}\n${BROWSER}\n${elsewhere}\n`, 53746, 4173)).toEqual(own);
    expect(endsIn(elsewhere, 53746, 4173)).toBeNull();
  });

  test('are nothing to say where the program that lists them is missing', async () => {
    expect(await connectionEnds(1, 4173, 'purlay-no-such-program')).toBeNull();
  });

  // The real command, on the system the browser jobs run on; no other has it.
  test('are read from the kernel on Linux, and nowhere else', async () => {
    const accepted = Promise.withResolvers<undefined>();
    const server = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        data: (): void => undefined,
        open: (socket): void => {
          socket.write('twelve bytes');
          accepted.resolve(undefined);
        },
      },
    });
    const read = Promise.withResolvers<undefined>();
    const client = await Bun.connect({
      hostname: '127.0.0.1',
      port: server.port,
      socket: {
        data: (): void => {
          read.resolve(undefined);
        },
      },
    });
    try {
      await Promise.all([accepted.promise, read.promise]);
      const ends = await connectionEnds(client.localPort, server.port);
      if (process.platform !== 'linux') expect(ends).toBeNull();
      else {
        expect(ends).toMatchObject({
          browser: { state: 'ESTAB', unread: 0, counters: { bytes_received: 12 } },
          front: { state: 'ESTAB', unacknowledged: 0, counters: { bytes_sent: 12 } },
        });
      }
    } finally {
      client.end();
      server.stop(true);
    }
  });
});
