/**
 * The smallest tree the document check passes, for `check-docs.test.ts` to plant one defect in.
 *
 * Every rule of `scripts/check-docs.py` reads something here: decisions, invariants, open questions, both kinds of
 * migration, the bundled modules in their three places, headings that links and citations land on, and enough source
 * files that the scans' own floors ("read almost nothing") are met rather than lowered.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DECISION, run } from '../check-docs-copy';

/** Written in two parts, so that this file does not itself cite a section that does not exist. */
export const SECTION = '§';

/** More than the source citation scan's floor of a hundred. */
const SOURCE_FILES = 110;

const decision = (number: number, title: string, body: string): string =>
  `# ${DECISION}${String(number)}. ${title}\n\n${body}\n`;

const COST = '**Cost of reversing.** None.';
const CITED = [3, 5, 250, 255].map((number) => `${DECISION}${String(number)}`).join(', ');

const FILES: Readonly<Record<string, string>> = {
  'README.md': '# Fixture\n',
  // It names every document of `docs/`, which the check asks of it.
  'docs/OVERVIEW.md': `# Overview

## Read in this order

PRD.md, ARCHITECTURE.md, SCHEMA.md, API.md, UX.md, CONFIG.md, MODULES.md, MODULES-HISTORY.md and DECISIONS.md.
`,
  'docs/PRD.md': `# Product\n\nDecided in ${CITED}.\n`,
  'docs/API.md': '# API\n',
  'docs/UX.md': '# Screens\n',
  'docs/SCHEMA.md': `# Schema

| Invariant | Holds |
| --- | --- |
| I-1 | one |
| I-2 | two |
| I-3 | three |

The attachment cap is 26214400 bytes.

\`\`\`
0007_message_content_limit.sql       the content limit
chat/0001_message_attachments.sql    attachments
\`\`\`
`,
  'docs/MODULES.md': `# Modules

## 8. What holds each rule

A test.

## 9. Checklist

A list.

## 12. Citations

A section a source file cites.
`,
  'docs/MODULES-HISTORY.md': `# Modules, history

## Measurements behind the rules of ${SECTION}7

Numbers.
`,
  'docs/CONFIG.md':
    '# Configuration\n\n| Name | Value |\n| --- | --- |\n| `MODULES` | `chat`, `projects` |\n',
  'docs/ARCHITECTURE.md': '# Architecture\n\n```\nfeatures/\n├── chat/\n└── projects/\n```\n',
  'docs/DECISIONS.md': '# Decisions\n\nThe record is a file per decision.\n',
  'docs/decisions/open-questions.md': '# Open\n\n**O-1 · A question nobody has answered.**\n',
  'docs/decisions/product/D-3-a-third-decision.md': decision(3, 'A third decision', 'Text.'),
  'docs/decisions/engineering/D-5-a-fifth-decision.md': decision(5, 'A fifth decision', 'Text.'),
  'docs/decisions/architecture/D-250-the-platform.md': decision(
    250,
    'The platform',
    `It refuses to serve beside a peer of another set.\n\n${COST}`,
  ),
  'docs/decisions/engineering/D-255-the-review.md': decision(255, 'The review', COST),
  'docs/changelog/changes.md': '# Changelog\n',
  'docs/changelog/unreleased/feat-x.md': '### Added\n\n- **X** — something\n',
  'packages/db/migrations/0007_message_content_limit.sql': 'select 1;\n',
  'packages/db/migrations/chat/0001_message_attachments.sql': 'select 1;\n',
  'apps/api/src/composition.ts':
    'export const bundledModules: readonly BundledModule[] = [\n  chatModule,\n  projectsModule,\n];\n',
};

/** Writes one file of a tree, making the directories on the way. */
export const write = (root: string, file: string, text: string): void => {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const trees: string[] = [];

/** A fresh tree the check passes, with the section lock the check itself writes for it. */
export const aTree = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'docs-tree-'));
  trees.push(root);
  for (const [file, text] of Object.entries(FILES)) write(root, file, text);
  for (let index = 0; index < SOURCE_FILES; index += 1)
    write(root, `apps/api/src/filler/source-${String(index)}.ts`, 'export {};\n');
  // The lock is written by the check and fails to be written only if the tree cannot be read.
  const locked = run(root, ['--write-sections']);
  if (locked.status !== 0) throw new Error(`the fixture's section lock: ${locked.output}`);
  return root;
};

/** Removes every tree made so far; an `afterEach`. */
export const removeTrees = (): void => {
  for (const tree of trees.splice(0)) rmSync(tree, { recursive: true, force: true });
};
