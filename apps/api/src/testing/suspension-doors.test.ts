/** That nothing which runs by itself, and no frame, is left undecided for a suspended workspace (D-569). */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ClientFrame } from '@purlay/types';
import { bundledModules, workersOf } from '../composition';
import { PLAN } from '../modules/jobs/schedule';
import { BESIDES, FRAMES, JOBS, TIMERS, WORKERS, type Door } from './suspension-doors';

const SOURCE = join(import.meta.dir, '..');
const REPOSITORY = join(SOURCE, '../../..');

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();

/** The served files that start a repeating timer. */
const filesWithATimer = (): string[] =>
  readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.includes('.test.'))
    .filter((path) => !/(^|\/)(?:testing|cli)\//.test(path))
    .filter((path) => /\bsetInterval\(/.test(readFileSync(join(SOURCE, path), 'utf8')));

describe('what becomes of a suspended workspace', () => {
  test('is decided for every job, every worker, every repeating timer and every frame', () => {
    expect(sorted(Object.keys(JOBS))).toEqual(sorted(PLAN.map((slot) => slot.job)));
    expect(sorted(Object.keys(WORKERS))).toEqual(
      sorted(bundledModules.flatMap((module) => workersOf(module).map((worker) => worker.name))),
    );
    expect(sorted(Object.keys(TIMERS))).toEqual(sorted(filesWithATimer()));
    expect(sorted(Object.keys(FRAMES))).toEqual(
      sorted(ClientFrame.anyOf.map((frame) => frame.properties.op.const)),
    );
  });

  const doors = Object.entries({ ...JOBS, ...WORKERS, ...TIMERS, ...FRAMES, ...BESIDES });

  test.each(doors)('%s: shown by a test there is, or said why', (_name, door: Door) => {
    if ('test' in door)
      expect(readFileSync(join(REPOSITORY, door.in), 'utf8')).toContain(door.test);
    else expect(('goesOn' in door ? door.goesOn : door.what).trim()).not.toBe('');
  });
});
