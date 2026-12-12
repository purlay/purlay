/**
 * The design gate on the real application (D-401): every value comes from the tokens, every place is read, or a named
 * exception says why not.
 *
 * `@purlay/tokens/provenance` scans every source file and stylesheet: the classes (followed through constants, tables,
 * imports, a function's returns and a component's props), the styles and the numeric constants that draw. What it
 * cannot read is not understood, and fails like a raw value does, unless `packages/tokens/exceptions.json` names it
 * with its reason and the decision that allows it. Taste (proportion, role choice, a negative, a nudge, the edge
 * grammar) is the measured report, `bun run design:report`, which never fails.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { decisionReader, parseExceptions } from '@purlay/tokens/exceptions';
import { auditApplication, judgeApplication } from '@purlay/tokens/provenance';

const root = new URL('.', import.meta.url).pathname;
const exceptions = parseExceptions(
  readFileSync(new URL('../../../packages/tokens/exceptions.json', import.meta.url), 'utf8'),
);
const decisions = decisionReader(new URL('../../../docs/decisions', import.meta.url).pathname);

describe('the design gate (D-401)', () => {
  test('reads the whole application, and says what it could not read', async () => {
    const audit = await auditApplication(root);
    // A check that found nothing proves nothing (CONTRIBUTING §6.4).
    expect(audit.scanned.classes).toBeGreaterThan(10_000);
    expect(audit.scanned.styles).toBeGreaterThan(50);
    expect(audit.scanned.constants).toBeGreaterThan(100);
    expect(audit.hard.length).toBeGreaterThan(0);
    const verdict = judgeApplication(audit, exceptions, decisions);
    process.stdout.write(`design gate: ${verdict.summary}\n`);
    expect(verdict.problems).toEqual([]);
    // The scan reads every source file: some 2 s alone, over 5 s beside the rest of the suite on a CI runner.
  }, 30_000);
});
