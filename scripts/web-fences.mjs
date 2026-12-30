// The lint fences of the web client's modules (D-277, `MODULES.md` §6), kept out of `eslint.config.mjs` so a test can
// run them, as `feature-fences.mjs` does for the API. A module's web code is the folder `apps/web/src/features/<id>`
// that holds a `manifest.ts`; everything else under `apps/web/src` is the core, which includes the shared `ui/`, `lib/`,
// `data/` and the shell. Two rules, both about a direction:
//
//   * a module imports no other module;
//   * the core imports no module, except `modules/registry.ts`, which imports the manifests, and the files listed in
//     `CORE_IMPORTS_OF_MODULES`, which only shrinks.
//
// ESLint sees one file and the specifier as it was written, so it holds the rule per importing file; the test that
// reads the compiler's resolution (`web-fences.test.ts`) holds it per import and keeps the list honest.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The ids of a client's modules: the folders under `features/` that hold a manifest, found rather than listed. */
export const webModuleIds = (features) =>
  existsSync(features)
    ? readdirSync(features, { withFileTypes: true })
        .filter(
          (entry) => entry.isDirectory() && existsSync(join(features, entry.name, 'manifest.ts')),
        )
        .map((entry) => entry.name)
        .sort()
    : [];

/**
 * The imports of a module's files that the core still makes, each with why it is there and what ends it, from the list in
 * `core-imports-of-modules.json`: data alone, so that a change of the client may take an entry off without touching a rule.
 * The list only shrinks: `web-fences.test.ts` fails for an import the core makes that is not here, for an entry that is no
 * longer an import, and for a list longer than its cap. Paths are relative to `apps/web/src`.
 */
export const CORE_IMPORTS_OF_MODULES = JSON.parse(
  readFileSync(new URL('./core-imports-of-modules.json', import.meta.url), 'utf8'),
).flatMap(({ reason, imports }) => imports.map(({ from, to }) => ({ from, to, reason })));

/**
 * One block for each module and one for the core. `webPatterns` are the restrictions every file of the web already has:
 * ESLint replaces a rule rather than merging it, so a block that adds one restates them.
 */
export const webFences = (src, ids, webPatterns, allowedImporters) => {
  const intoAModule = (names, why) => ({
    regex: String.raw`^(\.\./)+(${names.join('|')})(/|$)|(^|/)features/(${names.join('|')})(/|$)`,
    message: why,
  });
  const files = (base) => [`${base}/**/*.ts`, `${base}/**/*.tsx`];
  const modules = ids.map((id) => {
    const others = ids.filter((other) => other !== id);
    return {
      files: files(`${src}/features/${id}`),
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              ...webPatterns,
              ...(others.length === 0
                ? []
                : [
                    intoAModule(
                      others,
                      `The module "${id}" imports no other module (${others.join(', ')}): they meet through the server's events and the contract, not through each other's screens. (D-277, MODULES.md §6)`,
                    ),
                  ]),
            ],
          },
        ],
      },
    };
  });
  return [
    ...modules,
    {
      files: files(src),
      ignores: [
        ...ids.flatMap((id) => files(`${src}/features/${id}`)),
        `${src}/modules/registry.ts`,
        // A test composes the whole client, and `testing/` is what tests are built with: neither is shipped.
        '**/*.test.ts',
        '**/*.test.tsx',
        `${src}/testing/**`,
        ...[...new Set(allowedImporters)].map((from) => `${src}/${from}`),
      ],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              ...webPatterns,
              intoAModule(
                ids,
                'The core imports no module: the shell reaches one through `modules/registry` and its manifest, and what is in `ui/`, `lib/` or `data/` is shared and has no module in it. A file that must stay is listed with its reason in `CORE_IMPORTS_OF_MODULES`, and the list only shrinks. (D-277, MODULES.md §6)',
              ),
            ],
          },
        ],
      },
    },
    {
      files: [`${src}/modules/registry.ts`],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              ...webPatterns,
              {
                regex: String.raw`(^|/)features/(${ids.join('|')})(?=/|$)(?!/manifest$)`,
                message:
                  'The registry imports each module’s manifest and nothing else: a manifest is data and one loader, so the shell carries no screen. (D-250, D-277)',
              },
            ],
          },
        ],
      },
    },
  ];
};
