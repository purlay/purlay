/**
 * Every browser picture is compared at a token step's colour distance, the still ones to the pixel (#1830, #1832).
 *
 * `apps/web/screenshot-tolerance.test.ts` holds the two tolerances' values to the Board's token steps; this holds the specs
 * to using them. A picture moved back to the suite's own options, or a spec that sets its own colour `threshold`, would be
 * blind again to a recoloured ground, as `board.png` was to the dark well of D-421.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const E2E = 'apps/web/e2e';
const read = (path: string): string => readFileSync(join(E2E, path), 'utf8');

describe('the browser pictures use the tolerance that sees a token step', () => {
  test('the Board, the List and the New project dialog are still pictures; the rest count a token step', () => {
    const spec = read('visual-projects.e2e.ts');
    for (const name of ['board.png', 'list.png', 'new-project.png']) {
      expect(spec).toContain(`'${name}', STILL`);
    }
    for (const name of ['overview.png', 'dashboard.png', 'panel.png']) {
      expect(spec).toContain(`'${name}', TOKEN_STEP`);
    }
  });

  test('the pictures with nothing that moves with the day are still pictures (D-426)', () => {
    const still = {
      'prerender.e2e.ts': ['shell-before-javascript.png'],
      'frame.e2e.ts': ['not-found.png', 'gallery.png'],
      'sign-in.e2e.ts': ['sign-in.png'],
      'visual.e2e.ts': ['shortcuts.png'],
      'states.e2e.ts': ['connection-lost.png'],
    };
    for (const [file, names] of Object.entries(still)) {
      const spec = read(file);
      for (const name of names)
        expect(spec).toMatch(
          new RegExp(`'${name.replace('.', '\\.')}', (\\{\\s*\\.\\.\\.)?STILL\\b`),
        );
    }
  });

  test('the suite takes its own options from the same file, so the tolerance test judges what runs', () => {
    expect(readFileSync('apps/web/playwright.config.ts', 'utf8')).toMatch(
      /^\s*toHaveScreenshot: SUITE,$/m,
    );
  });

  test('no spec sets its own colour threshold or pixel budget', () => {
    const setting = readdirSync(E2E, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts'))
      .filter((path) => /\b(threshold|maxDiffPixels|maxDiffPixelRatio)\s*:/.test(read(path)));
    expect(setting).toEqual([]);
  });
});
