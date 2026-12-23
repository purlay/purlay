/**
 * The TLS settings as the migration CLI reads them (`tlsFromEnvironment`, D-91, D-92). That the API's configuration reads the
 * same is held there (`config.test.ts`); here, what each spelling means.
 * And the double a test leases in place of a database: it refuses as a pool with nothing to give does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import {
  createDatabase,
  DatabaseUnavailableError,
  leasableStandIn,
  leasingExecutor,
  readCaFile,
  tlsFromEnvironment,
} from './client';

let directory = '';
let authority = '';

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'database-ca-'));
  authority = join(directory, 'ca.pem');
  writeFileSync(authority, 'the certificate of an authority');
});

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('TLS to the database, from the environment', () => {
  test.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['0', false],
    ['true', true],
    ['1', true],
  ])('DATABASE_SSL=%p is ssl %p', (value, ssl) => {
    expect(tlsFromEnvironment({ DATABASE_SSL: value })).toEqual({ ssl });
  });

  test.each(['yes', 'TRUE', 'require'])(
    'DATABASE_SSL=%s is refused, not read as off: a migration must not run in the clear for a typo',
    (value) => {
      expect(() => tlsFromEnvironment({ DATABASE_SSL: value })).toThrow(
        `DATABASE_SSL must be true or false, not "${value}"`,
      );
    },
  );

  test('a CA file is read when TLS is on, and an empty name is none', () => {
    expect(tlsFromEnvironment({ DATABASE_SSL: 'true', DATABASE_SSL_CA_FILE: authority })).toEqual({
      ssl: true,
      sslCa: 'the certificate of an authority',
    });
    expect(tlsFromEnvironment({ DATABASE_SSL: 'true', DATABASE_SSL_CA_FILE: '' })).toEqual({
      ssl: true,
    });
  });

  test('a CA file with TLS off is refused: nothing would be checked against it', () => {
    expect(() => tlsFromEnvironment({ DATABASE_SSL_CA_FILE: authority })).toThrow(
      'DATABASE_SSL_CA_FILE needs DATABASE_SSL=true',
    );
  });

  test('a CA file that cannot be read stops the start, naming it and keeping the cause', () => {
    const missing = join(directory, 'missing.pem');
    let refused: unknown;
    try {
      readCaFile(missing);
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(Error);
    expect((refused as Error).message).toBe(`DATABASE_SSL_CA_FILE cannot be read: ${missing}`);
    expect((refused as Error).cause).toBeDefined();
  });
});

describe('a stand-in for a database, leased', () => {
  test('refuses every connection with the failure it was given, hands the lease back, and closes', async () => {
    const failure = new Error('reached by something that must not touch it');
    const standIn = leasableStandIn(
      createDatabase({ connectionString: 'postgres://none@localhost:1/none' }),
      failure,
    );
    let released = 0;
    const leased = leasingExecutor(standIn, () =>
      Promise.resolve({
        release: () => {
          released += 1;
        },
      }),
    );
    let refused: unknown;
    try {
      await sql`select 1`.execute(leased);
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(DatabaseUnavailableError);
    expect((refused as Error).cause).toBe(failure);
    expect(released).toBe(1);
    await leased.destroy();
  });
});
