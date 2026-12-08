import { describe, expect, test } from 'bun:test';
import { refusal, tookSettings } from './nondurable-server';

/**
 * `bun run db:nondurable` turns durability off for a whole server: a developer's, which holds their own data,
 * must be refused before anything is touched. The guard runs first, so these need no database.
 */
describe('db:nondurable refuses a server nobody declared throwaway', () => {
  const dev = 'postgres://purlay:purlay@localhost:1/purlay';

  test('no server named at all', () => {
    expect(refusal({})).toContain('DATABASE_URL is not set');
  });

  test('the development database, with no allowance', () => {
    expect(refusal({ DATABASE_URL: dev })).toContain('PURLAY_ALLOW_NONDURABLE_ON=purlay');
  });

  test('an allowance for another database is not an allowance for this one', () => {
    expect(
      refusal({ DATABASE_URL: dev, PURLAY_ALLOW_NONDURABLE_ON: 'purlay_spike' }),
    ).toBeDefined();
  });

  test('a query string does not hide the name', () => {
    expect(
      refusal({ DATABASE_URL: `${dev}?sslmode=disable`, PURLAY_ALLOW_NONDURABLE_ON: 'purlay' }),
    ).toBeUndefined();
    expect(refusal({ DATABASE_URL: `${dev}?sslmode=disable` })).toBeDefined();
  });

  test('the allowance naming exactly this database passes', () => {
    expect(refusal({ DATABASE_URL: dev, PURLAY_ALLOW_NONDURABLE_ON: 'purlay' })).toBeUndefined();
  });

  test('the command refuses with exit code 2 and touches nothing (the port is dead)', () => {
    const result = Bun.spawnSync(['bun', '--no-env-file', 'scripts/db-nondurable.ts'], {
      env: { PATH: process.env['PATH'] ?? '', DATABASE_URL: dev },
      stderr: 'pipe',
      stdout: 'pipe',
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain('a crash can then corrupt every database there');
  });
});

describe('db:nondurable says the server took the settings', () => {
  test('only when every one of them is off', () => {
    expect(tookSettings({ fsync: 'off', synchronous_commit: 'off', full_page_writes: 'off' })).toBe(
      true,
    );
    expect(tookSettings({ fsync: 'off', synchronous_commit: 'on', full_page_writes: 'off' })).toBe(
      false,
    );
    // A reload not yet acted on, or a setting not read at all, is not taken.
    expect(tookSettings({ fsync: 'off', synchronous_commit: 'off' })).toBe(false);
  });
});
