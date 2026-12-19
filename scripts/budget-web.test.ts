/**
 * The web build's sizes, reported and never failed (D-370), and its first page's shape, proven to fail: a grammar, a second
 * locale or a module's code in the initial chunks is named — against builds the test writes itself, so it never depends on
 * what Vite happened to emit today.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  describeReport,
  initialAssets,
  main,
  measure,
  moduleChunks,
  moduleIds,
  moduleProblems,
  screenSources,
  shapeProblems,
  webModules,
} from './budget-web';
import { staticClosure, webImports } from './web-imports';

const FEATURES_DIRECTORY = join(import.meta.dirname, '..', 'apps', 'web', 'src', 'features');
/** The client's import graph, read once for the file: reading it is what costs, and every test but one is about the judging. */
const GRAPH = webImports(join(FEATURES_DIRECTORY, '..'));

const made: string[] = [];
afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A build with these files; `index.html` loads the entry and preloads `preload`. */
const aBuild = (files: Record<string, string | Buffer>, preload: string[] = []): string => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-'));
  made.push(dist);
  mkdirSync(join(dist, 'assets'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dist, name), content);
  writeFileSync(
    join(dist, 'index.html'),
    `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-aaa.js"></script>
${preload.map((href) => `<link rel="modulepreload" crossorigin href="/${href}">`).join('\n')}
<link rel="stylesheet" href="/assets/index-aaa.css">
<script src="/theme-init.js"></script>
<script src="https://cdn.example/analytics.js"></script>
</head><body><div id="root"></div></body></html>`,
  );
  return dist;
};

/** Bytes that do not compress, so a "fat chunk" really is fat once gzipped. */
const incompressible = (bytes: number): Buffer =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(bytes)));

/** The files of a build whose shell has a source map listing `sources`, and whose chunks of chat and projects are these. */
const aShell = (
  sources: string[],
  chat: Buffer | string | null = 'x',
  projects: Buffer | string | null = 'x',
): Record<string, string | Buffer> => ({
  'assets/index-aaa.js': 'x',
  'assets/index-aaa.js.map': JSON.stringify({ sources, sourcesContent: sources.map(() => 'x') }),
  'theme-init.js': 'x',
  ...(chat === null ? {} : { 'assets/chat-ccc.js': chat }),
  ...(projects === null ? {} : { 'assets/no-project-screen-ddd.js': projects }),
});

describe('which files are initial', () => {
  test('the entry script and the preloads, local only, and not the stylesheet or an outside script', () => {
    const html = readableHtml();
    expect(initialAssets(html)).toEqual([
      'assets/index-aaa.js',
      'theme-init.js',
      'assets/vendor-bbb.js',
    ]);
  });

  test('a preload written with href first is found too', () => {
    expect(initialAssets('<link href="/assets/x.js" rel="modulepreload">')).toEqual([
      'assets/x.js',
    ]);
  });
});

const readableHtml = (): string => `<script type="module" src="/assets/index-aaa.js"></script>
<link rel="modulepreload" href="/assets/vendor-bbb.js">
<link rel="stylesheet" href="/assets/index-aaa.css">
<script src="/theme-init.js"></script>
<script src="https://cdn.example/analytics.js"></script>
<link rel="modulepreload" href="//cdn.example/x.js">`;

describe('the measurement', () => {
  test('is gzipped, summed across the initial chunks, and listed largest first', () => {
    const dist = aBuild(
      {
        'assets/index-aaa.js': 'a'.repeat(50_000),
        'assets/vendor-bbb.js': incompressible(20_000),
        'theme-init.js': 'x',
        'assets/lazy-ccc.js': incompressible(900_000),
      },
      ['assets/vendor-bbb.js'],
    );
    const report = measure(dist);
    expect(report.chunks.map((c) => c.file)).toEqual([
      'assets/vendor-bbb.js',
      'assets/index-aaa.js',
      'theme-init.js',
    ]);
    expect(report.chunks[0]?.gzip).toBeGreaterThan(15_000);
    // The repetitive entry compresses hard; a lazy chunk is not in the total at all.
    expect(report.chunks[1]?.gzip).toBeLessThan(500);
    expect(report.totalGzip).toBe(report.chunks.reduce((sum, c) => sum + c.gzip, 0));
    expect(report.totalRaw).toBe(50_000 + 20_000 + 1);
  });

  test('is said gzipped and raw, with no line to be held to', () => {
    const dist = aBuild({ 'assets/index-aaa.js': incompressible(10_000), 'theme-init.js': 'x' });
    const report = measure(dist);
    expect(shapeProblems(dist, report)).toEqual([]);
    const text = describeReport(report);
    expect(text).toContain("first page's JavaScript:");
    expect(text).toContain('raw');
    expect(text).not.toContain(' of ');
  });
});

describe('a large first page', () => {
  test('is reported with its chunks, and is not a failure (D-370)', () => {
    const dist = aBuild({
      ...aShell([]),
      'assets/index-aaa.js': incompressible(600 * 1024),
    });
    const result = main(dist, GRAPH);
    expect(result.code).toBe(0);
    expect(result.err).toBe('');
    expect(result.out).toMatch(/first page's JavaScript: 6\d\d\.\d\d KB gzipped/);
    expect(result.out).toContain('assets/index-aaa.js');
  });

  test('with a source map, names the sources inside the largest chunk', () => {
    const dist = aBuild({
      'assets/index-aaa.js': incompressible(10_000),
      'theme-init.js': 'x',
      'assets/index-aaa.js.map': JSON.stringify({
        sources: ['src/small.ts', 'node_modules/huge-library/index.js'],
        sourcesContent: ['a', 'b'.repeat(5_000)],
      }),
    });
    const text = describeReport(measure(dist));
    expect(text).toContain('largest sources in assets/index-aaa.js');
    expect(text.indexOf('huge-library')).toBeLessThan(text.indexOf('small.ts'));
  });

  test('a map with no sources, or no content, does not break the report', () => {
    const dist = aBuild({
      'assets/index-aaa.js': 'x',
      'theme-init.js': 'x',
      'assets/index-aaa.js.map': '{}',
    });
    expect(describeReport(measure(dist))).not.toContain('largest sources');
    const partial = aBuild({
      'assets/index-aaa.js': 'x',
      'theme-init.js': 'x',
      'assets/index-aaa.js.map': JSON.stringify({ sources: ['a.ts'] }),
    });
    expect(describeReport(measure(partial))).toContain('a.ts');
  });
});

describe('the shape the budget protects', () => {
  test('a highlighter grammar in an initial chunk is named', () => {
    const dist = aBuild({
      'assets/index-aaa.js': 'const g = {"scopeName":"source.ts"};',
      'theme-init.js': 'x',
    });
    const problems = shapeProblems(dist, measure(dist));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('assets/index-aaa.js contains syntax-highlighting code');
  });

  test('a module’s screen in an initial chunk is named, for every module that has a manifest, and the word it is found by is the screen’s own', () => {
    for (const id of moduleIds()) {
      const dist = aBuild({
        'assets/index-aaa.js': `h("div",{"data-screen":"screen-of-the-${id}-module"})`,
        'theme-init.js': 'x',
      });
      const problems = shapeProblems(dist, measure(dist));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(`assets/index-aaa.js contains the ${id} module's screen`);
    }
    const clean = aBuild({ 'assets/index-aaa.js': 'const shell = 1;', 'theme-init.js': 'x' });
    expect(shapeProblems(clean, measure(clean))).toEqual([]);
    // The word lives in the screen's file, the one `load` imports, not in a manifest the shell carries. Chat is found by
    // its sources instead.
    for (const module of webModules().filter(({ id }) => id !== 'chat')) {
      const screen = screenSources(module, GRAPH).find((file) =>
        file.startsWith(`features/${module.entry ?? ''}.`),
      );
      expect(readFileSync(join(FEATURES_DIRECTORY, '..', screen ?? ''), 'utf8')).toContain(
        `'screen-of-the-${module.id}-module'`,
      );
    }
  });

  test('the modules are the ids their manifests declare, found by the folder they sit in', () => {
    const declared = readdirSync(FEATURES_DIRECTORY).filter((folder) =>
      existsSync(join(FEATURES_DIRECTORY, folder, 'manifest.ts')),
    );
    expect(moduleIds()).toHaveLength(declared.length);
    expect(moduleIds().length).toBeGreaterThanOrEqual(2);
    const folders = mkdtempSync(join(tmpdir(), 'features-'));
    made.push(folders);
    for (const [name, text] of [
      ['a/manifest.ts', "export const a = defineModule({\n  id: 'alpha-beta',\n  load: x,\n});"],
      ['b/other.ts', 'x'],
      ['c/manifest.ts', 'export const c = {};'],
    ] as const) {
      mkdirSync(join(folders, name.split('/')[0] ?? ''), { recursive: true });
      writeFileSync(join(folders, name), text);
    }
    expect(() => moduleIds(folders)).toThrow('declares no');
    rmSync(join(folders, 'c'), { recursive: true });
    expect(moduleIds(folders)).toEqual(['alpha-beta']);
  });

  test('two locale catalogues in the initial chunks is named; one is allowed', () => {
    const both = aBuild(
      {
        'assets/index-aaa.js': 'x',
        'assets/en-AAA.js': 'x',
        'assets/tr-BBB.js': 'x',
        'theme-init.js': 'x',
      },
      ['assets/en-AAA.js', 'assets/tr-BBB.js'],
    );
    expect(shapeProblems(both, measure(both))[0]).toContain('2 locale catalogues');
    const one = aBuild(
      { 'assets/index-aaa.js': 'x', 'assets/en-AAA.js': 'x', 'theme-init.js': 'x' },
      ['assets/en-AAA.js'],
    );
    expect(shapeProblems(one, measure(one))).toEqual([]);
  });
});

describe('the files the first page is cut into', () => {
  test('initial modules in more than one file are named; a locale catalogue beside the entry is not', () => {
    const cut = aBuild(
      { 'assets/index-aaa.js': 'x', 'assets/toast-bbb.js': 'x', 'theme-init.js': 'x' },
      ['assets/toast-bbb.js'],
    );
    const problems = shapeProblems(cut, measure(cut));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('cut into 2 files (assets/index-aaa.js, assets/toast-bbb.js)');
    const whole = aBuild({ 'assets/index-aaa.js': 'x', 'theme-init.js': 'x' });
    expect(shapeProblems(whole, measure(whole))).toEqual([]);
  });

  test('a push worker that imports a chunk is named; one that imports nothing is not', () => {
    for (const imports of ['import"./assets/index-aaa.js";', 'self.x = import("./a.js");']) {
      const dist = aBuild({
        'assets/index-aaa.js': 'x',
        'theme-init.js': 'x',
        'push-worker.js': imports,
      });
      const problems = shapeProblems(dist, measure(dist));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('push-worker.js imports another file');
    }
    const alone = aBuild({
      'assets/index-aaa.js': 'x',
      'theme-init.js': 'x',
      'push-worker.js': 'var important = 1; self.addEventListener("push", () => important);',
    });
    expect(shapeProblems(alone, measure(alone))).toEqual([]);
  });
});

describe("where each module's code is", () => {
  const problemsOf = (files: Record<string, string | Buffer>, features?: string): string[] => {
    const dist = aBuild(files);
    return moduleProblems(dist, measure(dist), features, GRAPH);
  };

  test("a shell with the other features and a chunk of each module's own passes", () => {
    expect(
      problemsOf(
        aShell([
          '../../src/features/chat/sidebar/sidebar.tsx',
          '../../src/features/chat/channel/feed-ports.tsx',
        ]),
      ),
    ).toEqual([]);
  });

  test("a module's lazy-only files are derived from its folder: its screens and the composer, not what the shell imports", () => {
    const sources = Object.fromEntries(
      webModules().map((module) => [module.id, screenSources(module, GRAPH)]),
    );
    expect(sources['chat']).toContain('features/chat/chat.ts');
    expect(sources['chat']).toContain('features/chat/channel/channel-screen.tsx');
    expect(sources['chat']).toContain('features/chat/unreads/unreads-screen.tsx');
    expect(sources['chat']).toContain('features/chat/composer/composer.tsx');
    expect(sources['chat']).toContain('features/chat/threads/thread.tsx');
    expect(sources['projects']).toEqual([
      'features/projects/assign-me.ts',
      'features/projects/blocking.ts',
      'features/projects/comment-drafts.ts',
      'features/projects/conflict.ts',
      'features/projects/dashboard/blocked-widget.tsx',
      'features/projects/dashboard/changes.ts',
      'features/projects/dashboard/chart-tips.tsx',
      'features/projects/dashboard/charts.tsx',
      'features/projects/dashboard/dashboard.css',
      'features/projects/dashboard/days.ts',
      'features/projects/dashboard/drill-sheet.tsx',
      'features/projects/dashboard/export-dialog.tsx',
      'features/projects/dashboard/export.ts',
      'features/projects/dashboard/hero.tsx',
      'features/projects/dashboard/model.ts',
      'features/projects/dashboard/moment.ts',
      'features/projects/dashboard/no-match-card.tsx',
      'features/projects/dashboard/no-match.ts',
      'features/projects/dashboard/overview-dashboard.tsx',
      'features/projects/dashboard/parts.tsx',
      'features/projects/dashboard/portfolio.tsx',
      'features/projects/dashboard/queries.ts',
      'features/projects/dashboard/recorded-week.tsx',
      'features/projects/dashboard/skeleton.tsx',
      'features/projects/dashboard/stored.ts',
      'features/projects/dashboard/summary.tsx',
      'features/projects/dashboard/weekly-review.tsx',
      'features/projects/description-editor-chunks.ts',
      'features/projects/description-editor.tsx',
      'features/projects/description-link.tsx',
      'features/projects/edit-project-dialog.tsx',
      'features/projects/estimate.ts',
      'features/projects/finish-anyway-dialog.tsx',
      'features/projects/follow-button.tsx',
      'features/projects/health-words.ts',
      'features/projects/health.tsx',
      'features/projects/issues-redirect.tsx',
      'features/projects/item-actions.ts',
      'features/projects/item-change.ts',
      'features/projects/item-comments.tsx',
      'features/projects/item-description.tsx',
      'features/projects/item-fields.tsx',
      'features/projects/item-links.tsx',
      'features/projects/item-mentions.tsx',
      'features/projects/item-moves.ts',
      'features/projects/item-panel.tsx',
      'features/projects/item-route.tsx',
      'features/projects/item-sub-items.tsx',
      'features/projects/keys.ts',
      'features/projects/markdown-text.tsx',
      'features/projects/my-work/done-lately.tsx',
      'features/projects/my-work/key-probe.tsx',
      'features/projects/my-work/model.ts',
      'features/projects/my-work/move-menu.tsx',
      'features/projects/my-work/my-work-bar.tsx',
      'features/projects/my-work/my-work-bulk.ts',
      'features/projects/my-work/my-work-context-menu.tsx',
      'features/projects/my-work/my-work-data.ts',
      'features/projects/my-work/my-work-drag.ts',
      'features/projects/my-work/my-work-palette.tsx',
      'features/projects/my-work/my-work-row.tsx',
      'features/projects/my-work/my-work-screen.tsx',
      'features/projects/new-item-dialog.tsx',
      'features/projects/new-item-kinds.ts',
      'features/projects/new-item.ts',
      'features/projects/new-project-dialog.tsx',
      'features/projects/no-project-head.tsx',
      'features/projects/no-project-screen.tsx',
      'features/projects/no-project.ts',
      'features/projects/opened-item.tsx',
      'features/projects/opened-project.tsx',
      'features/projects/optimistic-change.ts',
      'features/projects/overview-filter.ts',
      'features/projects/overview-query.ts',
      'features/projects/overview-screen.tsx',
      'features/projects/overview-table.tsx',
      'features/projects/palette-actions.tsx',
      'features/projects/palette-places.tsx',
      'features/projects/palette-source.tsx',
      'features/projects/panel-outside.ts',
      'features/projects/parts/action-button.tsx',
      'features/projects/parts/action-cycle.ts',
      'features/projects/parts/blocked-chip.tsx',
      'features/projects/parts/board-card.tsx',
      'features/projects/parts/bulk-due-picker.tsx',
      'features/projects/parts/card-due.tsx',
      'features/projects/parts/card-options-menu.tsx',
      'features/projects/parts/card-options.ts',
      'features/projects/parts/day-picker-model.ts',
      'features/projects/parts/day-picker.tsx',
      'features/projects/parts/density-switch.tsx',
      'features/projects/parts/density.ts',
      'features/projects/parts/face.tsx',
      'features/projects/parts/health-pill.tsx',
      'features/projects/parts/item-context-menu.tsx',
      'features/projects/parts/item-menu.tsx',
      'features/projects/parts/kept-place.ts',
      'features/projects/parts/panel-waiting.tsx',
      'features/projects/parts/person-picker.tsx',
      'features/projects/parts/phone-cycle.ts',
      'features/projects/parts/pill.tsx',
      'features/projects/parts/place-picker.tsx',
      'features/projects/parts/preloadable.tsx',
      'features/projects/parts/remembered-choice.ts',
      'features/projects/parts/row-choice.ts',
      'features/projects/parts/segment-track.tsx',
      'features/projects/parts/selection-bar.tsx',
      'features/projects/parts/split-action-button.tsx',
      'features/projects/parts/summary-strip.tsx',
      'features/projects/parts/table-frame.ts',
      'features/projects/parts/view-fields.ts',
      'features/projects/parts/work-button.tsx',
      'features/projects/parts/work-dialog.tsx',
      'features/projects/parts/work-field.tsx',
      'features/projects/parts/work-glyph.tsx',
      'features/projects/parts/work-menu.tsx',
      'features/projects/parts/work-page.tsx',
      'features/projects/parts/work-states.tsx',
      'features/projects/parts/work-summary.ts',
      'features/projects/parts/work-toast.tsx',
      'features/projects/person-match.ts',
      'features/projects/project-head.tsx',
      'features/projects/project-screen.tsx',
      'features/projects/project-store.ts',
      'features/projects/project-work.ts',
      'features/projects/projects-api.ts',
      'features/projects/projects-sidebar.tsx',
      'features/projects/rail-counts.tsx',
      'features/projects/reveal.ts',
      'features/projects/same-value.ts',
      'features/projects/screen-keys.ts',
      'features/projects/status-moves.ts',
      'features/projects/testing/project-world.tsx',
      'features/projects/testing/settle-hold.ts',
      'features/projects/today.ts',
      'features/projects/views/add-view-menu.tsx',
      'features/projects/views/assignee-move.ts',
      'features/projects/views/board-choice.tsx',
      'features/projects/views/board-column-head.tsx',
      'features/projects/views/board-lanes.ts',
      'features/projects/views/board-skeleton.tsx',
      'features/projects/views/board-view.tsx',
      'features/projects/views/board-wip.tsx',
      'features/projects/views/bulk-bar.tsx',
      'features/projects/views/bulk-changes.ts',
      'features/projects/views/bulk-delete.tsx',
      'features/projects/views/calendar-agenda.tsx',
      'features/projects/views/calendar-day-list.tsx',
      'features/projects/views/calendar-drag.ts',
      'features/projects/views/calendar-grid.tsx',
      'features/projects/views/calendar-model.ts',
      'features/projects/views/calendar-moves.ts',
      'features/projects/views/calendar-prefs.ts',
      'features/projects/views/calendar-skeleton.tsx',
      'features/projects/views/calendar-view.tsx',
      'features/projects/views/calendar-words.ts',
      'features/projects/views/card-changes.ts',
      'features/projects/views/chosen-menu.tsx',
      'features/projects/views/close-stage-dialog.tsx',
      'features/projects/views/collapsed-columns.ts',
      'features/projects/views/column-change.ts',
      'features/projects/views/column-head.tsx',
      'features/projects/views/column-hues.ts',
      'features/projects/views/column-summary.ts',
      'features/projects/views/fields-popover.tsx',
      'features/projects/views/item-looks.ts',
      'features/projects/views/item-views.ts',
      'features/projects/views/list-columns.ts',
      'features/projects/views/list-context-menu.tsx',
      'features/projects/views/list-drag.ts',
      'features/projects/views/list-view.tsx',
      'features/projects/views/manual-order.ts',
      'features/projects/views/more-filters-panel.tsx',
      'features/projects/views/more-filters.ts',
      'features/projects/views/new-view.tsx',
      'features/projects/views/project-views.ts',
      'features/projects/views/refusal-toasts.ts',
      'features/projects/views/revealed.ts',
      'features/projects/views/row-hold.ts',
      'features/projects/views/row-parts.tsx',
      'features/projects/views/saved-sort.ts',
      'features/projects/views/saved-views-query.ts',
      'features/projects/views/saved-views.ts',
      'features/projects/views/shipped-views.ts',
      'features/projects/views/sort-chain-line.tsx',
      'features/projects/views/sort-chain.ts',
      'features/projects/views/sort-context.ts',
      'features/projects/views/sort-head.tsx',
      'features/projects/views/sort-menu.tsx',
      'features/projects/views/sort-words.ts',
      'features/projects/views/stage-cell.tsx',
      'features/projects/views/timeline-arrows.tsx',
      'features/projects/views/timeline-card.tsx',
      'features/projects/views/timeline-context-menu.tsx',
      'features/projects/views/timeline-drag.ts',
      'features/projects/views/timeline-grid.tsx',
      'features/projects/views/timeline-keys.ts',
      'features/projects/views/timeline-lane-note.tsx',
      'features/projects/views/timeline-links.ts',
      'features/projects/views/timeline-look.ts',
      'features/projects/views/timeline-model.ts',
      'features/projects/views/timeline-plan.ts',
      'features/projects/views/timeline-prefs.ts',
      'features/projects/views/timeline-skeleton.tsx',
      'features/projects/views/timeline-tray.tsx',
      'features/projects/views/timeline-view.tsx',
      'features/projects/views/timeline-words.ts',
      'features/projects/views/tree-add-item.tsx',
      'features/projects/views/tree-lines.ts',
      'features/projects/views/tree-row.tsx',
      'features/projects/views/tree-view.tsx',
      'features/projects/views/use-view-bar.tsx',
      'features/projects/views/view-bar.tsx',
      'features/projects/views/view-chunks.ts',
      'features/projects/views/view-fit.ts',
      'features/projects/views/view-motion.ts',
      'features/projects/views/view-state.ts',
      'features/projects/views/wip-meter.ts',
      'features/projects/work-item-text.ts',
      'features/projects/workspace-days.ts',
    ]);
    // The manifest and the tests are not held, nor what the shell imports with a listed reason or what that imports.
    expect(sources['chat']?.some((file) => file.endsWith('manifest.ts'))).toBe(false);
    expect(sources['chat']?.some((file) => file.endsWith('.test.tsx'))).toBe(false);
    expect(sources['chat']).not.toContain('features/chat/channel/feed-ports.tsx');
    expect(sources['chat']).not.toContain('features/chat/sidebar/channel-list.tsx');
  });

  test('a chat screen or the composer in the shell is named, and the shared files are not', () => {
    const [problem, ...rest] = problemsOf(
      aShell([
        '../../src/features/chat/channel/channel-screen.tsx',
        '../../src/features/chat/composer/composer.tsx',
        '../../src/features/chat/channel/feed-ports.tsx',
      ]),
    );
    expect(rest).toEqual([]);
    expect(problem).toContain("assets/index-aaa.js contains the chat module's code");
    expect(problem).toContain(
      'features/chat/channel/channel-screen.tsx, features/chat/composer/composer.tsx',
    );
    expect(problem).not.toContain('feed-ports');
  });

  test("projects' screen in the shell is named", () => {
    const [problem, ...rest] = problemsOf(
      aShell(['../../src/features/projects/no-project-screen.tsx']),
    );
    expect(rest).toEqual([]);
    expect(problem).toContain("assets/index-aaa.js contains the projects module's code");
  });

  test('a shell with no source map is a failure that says how to build one, not a pass', () => {
    const [problem] = problemsOf({
      'assets/index-aaa.js': 'x',
      'theme-init.js': 'x',
      'assets/chat-ccc.js': 'x',
      'assets/no-project-screen-ddd.js': 'x',
    });
    expect(problem).toContain('no source map');
    expect(problem).toContain('bun run build:web:mapped');
  });

  test('a build with no chunk of a module’s own is named, for each module', () => {
    const [chat] = problemsOf(aShell([], null));
    expect(chat).toContain(
      "the chat module's screens have no chunk of their own (assets/chat-*.js)",
    );
    const [projects] = problemsOf(aShell([], 'x', null));
    expect(projects).toContain('no chunk of their own (assets/no-project-screen-*.js)');
  });

  test('a large shell or a large chunk of a module is not a problem: sizes are reported, never judged (D-370)', () => {
    expect(
      problemsOf({
        ...aShell([], incompressible(200 * 1024), incompressible(100 * 1024)),
        'assets/index-aaa.js': incompressible(600 * 1024),
        'assets/index-aaa.js.map': JSON.stringify({ sources: [], sourcesContent: [] }),
      }),
    ).toEqual([]);
  });

  test('a manifest that loads no entry is named, and a module of any size is not asked for a bound', () => {
    const features = mkdtempSync(join(tmpdir(), 'features-'));
    made.push(features);
    for (const [name, text] of [
      [
        'notes/manifest.ts',
        "defineModule({\n  id: 'notes',\n  load: () => import('./notes-screen'),\n});",
      ],
      ['notes/notes-screen.tsx', 'export const x = 1;'],
      ['odd/manifest.ts', "defineModule({\n  id: 'odd',\n  load: load,\n});"],
    ] as const) {
      mkdirSync(join(features, name.split('/')[0] ?? ''), { recursive: true });
      writeFileSync(join(features, name), text);
    }
    const problems = problemsOf({ ...aShell([]), 'assets/notes-screen-eee.js': 'x' }, features);
    expect(problems.some((problem) => problem.includes('notes'))).toBe(false);
    expect(
      problems.some((problem) => problem.includes("the odd module's manifest does not load")),
    ).toBe(true);
  });

  test("projects' client is not reached from the first page: the shell's static imports hold neither its screens nor its endpoints", () => {
    const shell = staticClosure(GRAPH, ['main.tsx']);
    const projects = webModules().find((module) => module.id === 'projects');
    expect(projects).toBeDefined();
    const held = [...(projects === undefined ? [] : screenSources(projects, GRAPH))].filter(
      (file) => shell.has(file),
    );
    expect(held).toEqual([]);
    expect(shell.has('data/endpoints/projects.ts')).toBe(false);
    // The manifest is the shell's to read, and stays in it.
    expect(shell.has('features/projects/manifest.ts')).toBe(true);
  });

  test("every chunk that holds a module's code is listed with its size, its entry first; a chunk of nobody's is not", () => {
    const lazy = (
      name: string,
      body: string | Buffer,
      source: string,
    ): Record<string, string | Buffer> => ({
      [`assets/${name}-abcdefgh.js`]: body,
      [`assets/${name}-abcdefgh.js.map`]: JSON.stringify({
        sources: [`../../src/${source}`],
        sourcesContent: ['x'],
      }),
    });
    const dist = aBuild({
      ...aShell([]),
      ...lazy('board-view', incompressible(30_000), 'features/projects/views/board-view.tsx'),
      ...lazy('emoji-grid', 'x', 'features/chat/composer/composer.tsx'),
      ...lazy('vendor', 'x', 'ui/button.tsx'),
    });
    const chunks = moduleChunks(dist, measure(dist), undefined, GRAPH);
    expect(chunks.map(({ module, file, entry }) => [module, file, entry])).toEqual([
      ['chat', 'assets/chat-ccc.js', true],
      ['projects', 'assets/no-project-screen-ddd.js', true],
      ['projects', 'assets/board-view-abcdefgh.js', false],
      ['chat', 'assets/emoji-grid-abcdefgh.js', false],
    ]);
    const board = chunks.find(({ file }) => file === 'assets/board-view-abcdefgh.js');
    expect(board?.gzip).toBeGreaterThan(25_000);
    const text = describeReport(measure(dist), chunks);
    expect(text).toContain("the projects module's chunks:");
    expect(text).toContain('assets/no-project-screen-ddd.js  (entry)');
    expect(text).toContain('assets/board-view-abcdefgh.js');
    expect(text).not.toContain('vendor');
  });
});

describe('the command', () => {
  test('passes quietly when the shape holds, with every size on stdout', () => {
    const dist = aBuild(aShell([]));
    const result = main(dist, GRAPH);
    expect(result.code).toBe(0);
    expect(result.err).toBe('');
    expect(result.out).toContain("first page's JavaScript");
    expect(result.out).toContain("the chat module's chunks:");
  });

  test('fails with the shape problem, and the sizes beside it, when the shape is broken', () => {
    const dist = aBuild({
      ...aShell([]),
      'assets/index-aaa.js': Buffer.concat([
        incompressible(500 * 1024),
        Buffer.from('"scopeName"'),
      ]),
    });
    const result = main(dist, GRAPH);
    expect(result.code).toBe(1);
    expect(result.err).not.toContain('budget');
    expect(result.err).toContain('syntax-highlighting');
    expect(result.out).toContain('assets/index-aaa.js');
  });

  // The one test that reads the repository's own import graph, as `bun run budget:web` does.
  test('fails when a chat screen is back in the shell, and says where it loads from, against the real tree', () => {
    const dist = aBuild(aShell(['../../src/features/chat/unreads/unreads-screen.tsx']));
    const result = main(dist);
    expect(result.code).toBe(1);
    expect(result.err).toContain('features/chat/unreads/unreads-screen.tsx');
    expect(result.err).toContain('features/chat/chat, on demand');
  });
});
