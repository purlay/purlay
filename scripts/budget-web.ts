/**
 * The web build's sizes, reported, and the shape of its first page, held (D-370, which ends the byte limits of D-49, D-196, D-365 and D-367).
 *
 *   bun run budget:web          measure apps/web/dist; print every size; exit 1 only for a shape problem
 *
 * **Sizes are reported, never judged.** The owner set that there is no byte budget: what a person feels is how fast the
 * product draws and answers, and that is held by the runtime gates (frame time, interaction latency, first render and
 * load, API latency, memory: `budget:browser`, `budget:latency`, `budget:api`). So this prints, every run, the first page's
 * JavaScript gzipped and raw, chunk by chunk, with the sources inside the largest when the build kept a source map
 * (`bun run build:web:mapped`), each module's entry chunk, and every other chunk that holds a module's code — so a jump in
 * size is seen and can be asked about, without a number to raise.
 *
 * **The shape is still held**, because it is not a size but what a server that does not run a module promises: no module's
 * code in the first page (D-250, D-277: a module's screens are a chunk of their own, found from its folder and its
 * manifest's `load`, and checked in the shell's source map, so a build without one fails rather than passing unproven), no
 * syntax-highlighting grammar there (D-36), at most one locale catalogue (D-41), the first page's modules in one file and the
 * push worker in one of its own (D-126, D-163).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CORE_IMPORTS_OF_MODULES } from './web-fences.mjs';
import { staticClosure, webImports, type WebImport } from './web-imports';

export interface Chunk {
  readonly file: string;
  readonly raw: number;
  readonly gzip: number;
}

export interface Report {
  readonly chunks: readonly Chunk[];
  readonly totalGzip: number;
  readonly totalRaw: number;
  /** Source files inside a chunk, largest first, when a source map was kept. */
  readonly sources: ReadonlyMap<
    string,
    readonly { readonly source: string; readonly bytes: number }[]
  >;
}

/** A script of this site's own: not a full URL and not a protocol-relative one. */
const isLocalScript = (reference: string): boolean =>
  !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(reference) && /^[^?#]+\.js$/.test(reference);

/** The scripts and preloads an `index.html` asks for first, as paths relative to the build. */
export const initialAssets = (indexHtml: string): string[] => {
  const found = new Set<string>();
  const patterns = [
    /<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g,
    /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"[^>]*>/g,
    /<link\b[^>]*\bhref="([^"]+)"[^>]*\brel="modulepreload"[^>]*>/g,
  ];
  for (const pattern of patterns) {
    for (const match of indexHtml.matchAll(pattern)) {
      const reference = match[1] ?? '';
      if (isLocalScript(reference)) found.add(reference.replace(/^\//, ''));
    }
  }
  return [...found];
};

/** Looks for the source map's sources, and how much source text each carries. */
const sourcesOf = (
  dist: string,
  file: string,
): { readonly source: string; readonly bytes: number }[] | null => {
  const path = join(dist, `${file}.map`);
  if (!existsSync(path)) return null;
  const map = JSON.parse(readFileSync(path, 'utf8')) as {
    sources?: string[];
    sourcesContent?: (string | null)[];
  };
  const sources = map.sources ?? [];
  return sources
    .map((source, index) => ({ source, bytes: map.sourcesContent?.[index]?.length ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes);
};

export const measure = (dist: string): Report => {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const chunks: Chunk[] = [];
  const sources = new Map<string, { source: string; bytes: number }[]>();
  for (const file of initialAssets(html)) {
    const bytes = readFileSync(join(dist, file));
    chunks.push({ file, raw: bytes.length, gzip: gzipSync(bytes).length });
    const inside = sourcesOf(dist, file);
    if (inside !== null) sources.set(file, inside);
  }
  chunks.sort((a, b) => b.gzip - a.gzip);
  return {
    chunks,
    totalGzip: chunks.reduce((sum, chunk) => sum + chunk.gzip, 0),
    totalRaw: chunks.reduce((sum, chunk) => sum + chunk.raw, 0),
    sources,
  };
};

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(2)} KB`;

/**
 * Markers that only a syntax-highlighting grammar carries: a TextMate grammar names its own
 * scope, and the scope names of the languages we ship. The word "shiki" is **not** one: the
 * loader that imports the highlighter on first use is legitimately in the initial chunk and
 * names the library and its CSS-variable prefix; what must stay out is the grammars.
 */
const GRAMMAR = /\btextmate\b|"scopeName"|source\.(?:ts|js|python|rust|go)\b/;
const LOCALE_CHUNK = /(?:^|\/)(?:en|tr)-[\w-]+\.js$/;
const MODULE_CHUNK = /^assets\/[^/]+\.js$/;
/**
 * What a module's lazy screen carries that nothing else does, by the id in the module's manifest (`MODULES.md` §6,
 * D-254): found in an initial chunk, the module is no longer a chunk of its own. The word is not in the manifest, which
 * the shell does carry: it is in the screen's file, as `PROJECTS_SCREEN` is, and a module with a manifest is
 * looked for without a line here. (Every file of a module is also looked for by its source, `screenSources`.)
 */
const screenMarker = (moduleId: string): string => `screen-of-the-${moduleId}-module`;

const SRC = join(import.meta.dirname, '..', 'apps', 'web', 'src');
const FEATURES = join(SRC, 'features');

let clientGraph: readonly WebImport[] | undefined;
/** The client's import graph, parsed out of every file of it: read once a process, when something first needs it. */
export const clientImports = (): readonly WebImport[] => (clientGraph ??= webImports(SRC));

/** A module of the client: the id its manifest declares, and the file its `load` imports, as a path under `features/`. */
export interface WebModule {
  readonly id: string;
  readonly folder: string;
  /** Without the extension, as the manifest writes it: `import('./chat')` is `chat/chat`; none when `load` is not that. */
  readonly entry: string | undefined;
}

/** Every `features/<folder>/manifest.ts` and what it declares: the `id`, and the `import('./x')` of `load`. */
export const webModules = (features = FEATURES): WebModule[] =>
  // Sorted: readdir's order is the file system's (hash order on Linux's ext4), and the report must not move with it.
  readdirSync(features)
    .sort()
    .flatMap((folder) => {
      const manifest = join(features, folder, 'manifest.ts');
      if (!existsSync(manifest)) return [];
      const text = readFileSync(manifest, 'utf8');
      const id = /^\s*id: '([\w-]+)',$/m.exec(text)?.[1];
      if (id === undefined) throw new Error(`${manifest} declares no \`id: '…'\` line`);
      const loaded = /\bload:\s*\(\)\s*=>\s*import\('\.\/([\w-]+)'\)/.exec(text)?.[1];
      return [{ id, folder, entry: loaded === undefined ? undefined : `${folder}/${loaded}` }];
    });

/** The ids of the modules whose manifests are in the client. */
export const moduleIds = (features = FEATURES): string[] =>
  webModules(features).map((module) => module.id);

/**
 * The files of a module that no initial chunk may hold, as paths under `src/` (D-277): everything in its folder but the
 * manifest and the tests, less what the core is allowed to import (`CORE_IMPORTS_OF_MODULES`) and what those files import
 * statically, which is in the shell for the reason listed there. Derived from the folder, so a file added to a module is
 * held without a line here, and a file the core stops importing is held from then on.
 */
export const screenSources = (
  module: WebModule,
  imports: readonly WebImport[] = clientImports(),
): string[] => {
  const resident = staticClosure(
    imports,
    CORE_IMPORTS_OF_MODULES.map(({ to }) => to),
  );
  const files = new Set(imports.flatMap(({ from, to }) => [from, to]));
  return [...files]
    .filter(
      (file) =>
        file.startsWith(`features/${module.folder}/`) &&
        file !== `features/${module.folder}/manifest.ts` &&
        !/\.test\.tsx?$/.test(file) &&
        !resident.has(file),
    )
    .sort();
};

/** The push worker, an entry of its own that must stay one file (D-126). */
const WORKER = 'push-worker.js';

/** What is wrong with the shape of the first page's chunks, one sentence each. */
export const shapeProblems = (dist: string, report: Report): string[] => {
  const problems: string[] = [];
  const locales = report.chunks.filter((chunk) => LOCALE_CHUNK.test(chunk.file));
  if (locales.length > 1) {
    problems.push(
      `the initial chunks carry ${String(locales.length)} locale catalogues (${locales.map((c) => c.file).join(', ')}); only the active one may load (D-41)`,
    );
  }
  const modules = report.chunks.filter(
    (chunk) => MODULE_CHUNK.test(chunk.file) && !LOCALE_CHUNK.test(chunk.file),
  );
  if (modules.length > 1) {
    problems.push(
      `the initial modules are cut into ${String(modules.length)} files (${modules.map((c) => c.file).join(', ')}); the build keeps them in the entry, where they compress together (D-163)`,
    );
  }
  const worker = join(dist, WORKER);
  if (existsSync(worker) && /^\s*import\b|\bimport\s*\(/m.test(readFileSync(worker, 'utf8'))) {
    problems.push(
      `${WORKER} imports another file; a worker is one file of its own and shares no chunk with the page (D-126, D-163)`,
    );
  }
  const ids = moduleIds();
  for (const chunk of report.chunks) {
    const text = readFileSync(join(dist, chunk.file), 'utf8');
    for (const module of ids) {
      const marker = screenMarker(module);
      if (text.includes(marker)) {
        problems.push(
          `${chunk.file} contains the ${module} module's screen; a module loads as a chunk of its own and the shell never carries it (D-250)`,
        );
      }
    }
  }
  for (const chunk of report.chunks) {
    if (GRAMMAR.test(readFileSync(join(dist, chunk.file), 'utf8'))) {
      problems.push(
        `${chunk.file} contains syntax-highlighting code; grammars load on first use and never in the initial chunks (D-36)`,
      );
    }
  }
  return problems;
};

/** What is wrong with where each module's code is, one sentence each: its chunk of its own, and its sources in the shell. */
export const moduleProblems = (
  dist: string,
  report: Report,
  features = FEATURES,
  imports?: readonly WebImport[],
): string[] => {
  const problems: string[] = [];
  const assets = join(dist, 'assets');
  const files = existsSync(assets) ? readdirSync(assets) : [];
  const modules = webModules(features);
  const lazyOnly: Record<string, string[]> = {};
  for (const module of modules) {
    if (module.entry === undefined) {
      problems.push(
        `the ${module.id} module's manifest does not load its screens with \`load: () => import('./…')\`, so its chunk cannot be found`,
      );
      continue;
    }
    if (entryChunkOf(module, files) === undefined) {
      problems.push(
        `the ${module.id} module's screens have no chunk of their own (assets/${entryName(module)}-*.js); they are imported statically again, or the entry features/${module.entry} is gone (D-250)`,
      );
    }
  }
  for (const { file } of report.chunks) {
    const sources = report.sources.get(file);
    if (sources === undefined) {
      if (file.startsWith('assets/index-')) {
        problems.push(
          `${file} has no source map, so the shell cannot be shown free of the modules' screens; build it with "bun run build:web:mapped"`,
        );
      }
      continue;
    }
    for (const module of modules) {
      const own = (lazyOnly[module.id] ??= screenSources(module, imports ?? clientImports()));
      const found = own.filter((only) =>
        sources.some(({ source }) => source.includes(`/src/${only}`)),
      );
      if (found.length > 0) {
        problems.push(
          `${file} contains the ${module.id} module's code (${found.slice(0, 4).join(', ')}${found.length > 4 ? `, and ${String(found.length - 4)} more` : ''}); it loads from the module's chunk, features/${module.entry ?? module.folder}, on demand and nothing in the shell may import it (D-250, D-277)`,
        );
      }
    }
  }
  return problems;
};

/** The name the build gives a module's entry chunk: its entry file's, as the manifest's `load` imports it. */
const entryName = (module: WebModule): string => module.entry?.split('/')[1] ?? '';

const entryChunkOf = (module: WebModule, files: readonly string[]): string | undefined => {
  const base = entryName(module);
  return files.find((file) => new RegExp(`^${base}-[\\w-]+\\.js$`).test(file));
};

/** A chunk's name as the build gives it: the file before the eight characters of its hash. */
const chunkName = (file: string): string | undefined => /^(.+)-[\w-]{8}\.js$/.exec(file)?.[1];

/** A module's chunk and its size: its entry, or another chunk that holds its code. */
export interface ModuleChunk {
  readonly module: string;
  readonly file: string;
  readonly entry: boolean;
  readonly gzip: number;
  readonly raw: number;
}

/**
 * Every chunk that is not in the first page and holds a module's code — its entry and the views, panels and primitives it
 * loads with `import()` — found by the module's files in the chunk's source map, so a chunk is listed whatever the build
 * calls it. Without source maps only the entries are found.
 */
export const moduleChunks = (
  dist: string,
  report: Report,
  features = FEATURES,
  imports?: readonly WebImport[],
): ModuleChunk[] => {
  const assets = join(dist, 'assets');
  if (!existsSync(assets)) return [];
  const files = readdirSync(assets).filter((name) => name.endsWith('.js'));
  const initial = new Set(report.chunks.map((chunk) => chunk.file));
  const modules = webModules(features);
  const lazyOnly: Record<string, string[]> = {};
  const sized = (module: WebModule, file: string, entry: boolean): ModuleChunk => {
    const bytes = readFileSync(join(assets, file));
    return {
      module: module.id,
      file: `assets/${file}`,
      entry,
      gzip: gzipSync(bytes).length,
      raw: bytes.length,
    };
  };
  const found: ModuleChunk[] = [];
  for (const module of modules) {
    const entry = entryChunkOf(module, files);
    if (entry !== undefined) found.push(sized(module, entry, true));
  }
  for (const file of [...files].sort()) {
    if (initial.has(`assets/${file}`)) continue;
    const sources = sourcesOf(dist, `assets/${file}`);
    const name = chunkName(file);
    if (sources === null || name === undefined) continue;
    for (const module of modules) {
      if (name === entryName(module)) continue;
      const own = (lazyOnly[module.id] ??= screenSources(module, imports ?? clientImports()));
      if (own.some((only) => sources.some(({ source }) => source.includes(`/src/${only}`)))) {
        found.push(sized(module, file, false));
      }
    }
  }
  return found;
};

export const describeReport = (report: Report, chunks: readonly ModuleChunk[] = []): string => {
  const lines = [
    `first page's JavaScript: ${kb(report.totalGzip)} gzipped, ${kb(report.totalRaw)} raw`,
    ...report.chunks.map(
      (chunk) =>
        `  ${kb(chunk.gzip).padStart(10)}  ${kb(chunk.raw).padStart(10)} raw  ${chunk.file}`,
    ),
  ];
  const largest = report.chunks[0];
  const inside = largest === undefined ? undefined : report.sources.get(largest.file);
  if (largest !== undefined && inside !== undefined && inside.length > 0) {
    lines.push(`  largest sources in ${largest.file} (by source size):`);
    for (const entry of inside.slice(0, 8))
      lines.push(`    ${kb(entry.bytes).padStart(10)}  ${entry.source}`);
  }
  for (const module of new Set(chunks.map((chunk) => chunk.module))) {
    const own = chunks.filter((chunk) => chunk.module === module);
    const total = own.reduce((sum, chunk) => sum + chunk.gzip, 0);
    lines.push(`the ${module} module's chunks: ${kb(total)} gzipped in ${String(own.length)}`);
    for (const chunk of [...own].sort(
      (x, y) => Number(y.entry) - Number(x.entry) || y.gzip - x.gzip,
    ))
      lines.push(
        `  ${kb(chunk.gzip).padStart(10)}  ${kb(chunk.raw).padStart(10)} raw  ${chunk.file}${chunk.entry ? '  (entry)' : ''}`,
      );
  }
  return lines.join('\n');
};

/** The command: every size on stdout, the shape's problems on stderr, and a failure only for those. */
export const main = (
  dist: string,
  imports?: readonly WebImport[],
): { readonly out: string; readonly err: string; readonly code: number } => {
  const report = measure(dist);
  const problems = [
    ...shapeProblems(dist, report),
    ...moduleProblems(dist, report, FEATURES, imports),
  ];
  return {
    out: `${describeReport(report, moduleChunks(dist, report, FEATURES, imports))}\n`,
    err: problems.length === 0 ? '' : `\n${problems.join('\n\n')}\n`,
    code: problems.length === 0 ? 0 : 1,
  };
};

if (import.meta.main) {
  const result = main(process.argv[2] ?? join(import.meta.dirname, '..', 'apps', 'web', 'dist'));
  process.stdout.write(result.out);
  process.stderr.write(result.err);
  process.exit(result.code);
}
