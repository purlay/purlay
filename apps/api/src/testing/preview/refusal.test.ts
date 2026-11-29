/**
 * The preview seed makes people with live sessions and hands their cookies to a browser that never signs in, so where it may run is
 * decided before it opens anything: never in production, and only on a scratch database the demo created.
 */
import { describe, expect, test } from 'bun:test';
import { previewRefusal } from './refusal';

const SCRATCH = 'postgres://purlay:purlay@localhost:5432/purlay_demo_preview';

describe('where the preview may be seeded', () => {
  test('a scratch demo database outside production is accepted', () => {
    expect(previewRefusal({ nodeEnv: undefined, databaseUrl: SCRATCH })).toBeNull();
    expect(previewRefusal({ nodeEnv: 'development', databaseUrl: SCRATCH })).toBeNull();
    expect(
      previewRefusal({
        nodeEnv: 'test',
        databaseUrl: 'postgres://purlay:purlay@localhost:5432/purlay_e2e',
      }),
    ).toBeNull();
  });

  test('production is refused, even on a scratch database', () => {
    expect(previewRefusal({ nodeEnv: 'production', databaseUrl: SCRATCH })).toMatch(/production/);
  });

  test('a database that is not a scratch demo database is refused', () => {
    for (const name of ['purlay', 'purlay_m1', 'purlay_template', 'demo_purlay']) {
      expect(
        previewRefusal({
          nodeEnv: 'development',
          databaseUrl: `postgres://purlay:purlay@localhost:5432/${name}`,
        }),
      ).toMatch(new RegExp(`"${name}"`));
    }
  });

  test('no database at all is refused', () => {
    expect(previewRefusal({ nodeEnv: 'development', databaseUrl: undefined })).toMatch(
      /DATABASE_URL/,
    );
  });
});
