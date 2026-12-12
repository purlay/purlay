/**
 * The named exceptions to the hard design gates (D-401).
 *
 * The gates hard-fail on provenance and accessibility only: a raw value that bypasses the tokens, a place the scanner
 * cannot read, a contrast under WCAG's floor. The one way past them is an entry in `packages/tokens/exceptions.json`:
 * an id, the gate, the sites it covers (each the finding's content key, never a file and a count), the value, the
 * reason and the decision record. The record must exist and name the id, so an exception is a decision the owner
 * reads in a record and in the generated token page, not a number in a list.
 *
 * A site that matches nothing is stale and refused, so a list cannot keep covering a value that changed or left.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GATES = [
  'raw-value',
  'unknown-class',
  'local-raw',
  'calc-factor',
  'not-understood',
  'constant',
  'contrast',
] as const;
export type Gate = (typeof GATES)[number];

export interface Exception {
  readonly id: string;
  readonly gate: Gate;
  /** The findings' content keys it covers: what was found, with no file and no line. */
  readonly sites: readonly string[];
  readonly value: string;
  readonly reason: string;
  /** `D-401`: the record that allows it, and names its id. */
  readonly decision: string;
}

/** One finding a hard gate makes: its gate, its content key, and where it is now (for the message only). */
export interface HardFinding {
  readonly gate: Gate;
  readonly site: string;
  readonly where: string;
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DECISION = /^D-\d+$/;

const isGate = (value: unknown): value is Gate =>
  typeof value === 'string' && (GATES as readonly string[]).includes(value);

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

const readEntry = (raw: unknown, at: number): Exception => {
  const where = `exceptions.json entry ${String(at + 1)}`;
  if (typeof raw !== 'object' || raw === null) throw new Error(`${where}: not an object`);
  const field = (name: string): unknown =>
    name in raw ? (raw as Record<string, unknown>)[name] : undefined;
  const id = text(field('id'));
  if (id === undefined || !ID.test(id)) throw new Error(`${where}: "id" must be kebab case`);
  const gate = field('gate');
  if (!isGate(gate)) throw new Error(`${id}: "gate" must be one of ${GATES.join(', ')}`);
  const sites = field('sites');
  if (
    !Array.isArray(sites) ||
    sites.length === 0 ||
    !sites.every((site) => text(site) !== undefined)
  )
    throw new Error(`${id}: "sites" must list the finding keys it covers, at least one`);
  const value = text(field('value'));
  if (value === undefined) throw new Error(`${id}: "value" must say the value excepted`);
  const reason = text(field('reason'));
  if (reason === undefined) throw new Error(`${id}: "reason" must say why`);
  const decision = text(field('decision'));
  if (decision === undefined || !DECISION.test(decision))
    throw new Error(`${id}: "decision" must be a record id, D-123`);
  return { id, gate, sites: sites.map(String), value, reason, decision };
};

export const parseExceptions = (source: string): readonly Exception[] => {
  const parsed: unknown = JSON.parse(source);
  const list =
    typeof parsed === 'object' && parsed !== null && 'exceptions' in parsed
      ? parsed.exceptions
      : undefined;
  if (!Array.isArray(list)) throw new Error('exceptions.json: "exceptions" must be a list');
  const read = list.map(readEntry);
  const ids = new Set<string>();
  const sites = new Set<string>();
  for (const one of read) {
    if (ids.has(one.id)) throw new Error(`exceptions.json: ${one.id} is named twice`);
    ids.add(one.id);
    for (const site of one.sites) {
      const key = `${one.gate} ${site}`;
      if (sites.has(key)) throw new Error(`exceptions.json: ${site} is excepted twice`);
      sites.add(key);
    }
  }
  return read;
};

export interface Judged {
  /** Hard findings no exception names: each one fails the gate. */
  readonly refused: readonly HardFinding[];
  /** Exceptions that are stale or not backed by their record. */
  readonly problems: readonly string[];
}

/**
 * Every hard finding is excepted by name or refused; every exception of the gates judged here matches a finding and is
 * named by its record. `decisionText` reads a record's text by id, undefined when there is none.
 */
export const judgeExceptions = (
  findings: readonly HardFinding[],
  exceptions: readonly Exception[],
  decisionText: (id: string) => string | undefined,
  gates: readonly Gate[] = GATES,
): Judged => {
  const judged = exceptions.filter((one) => gates.includes(one.gate));
  const covered = new Set(judged.flatMap((one) => one.sites.map((site) => `${one.gate} ${site}`)));
  const found = new Set(findings.map((one) => `${one.gate} ${one.site}`));
  const refused = findings.filter((one) => !covered.has(`${one.gate} ${one.site}`));
  const problems: string[] = [];
  for (const one of judged) {
    for (const site of one.sites) {
      if (!found.has(`${one.gate} ${site}`))
        problems.push(`${one.id}: ${site} matches nothing now; remove it, or name the new value`);
    }
    const record = decisionText(one.decision);
    if (record === undefined)
      problems.push(`${one.id}: ${one.decision} does not exist in docs/decisions`);
    // Named as an id (`soft-control-edge`), not as a word a record happens to use.
    else if (!record.includes(`\`${one.id}\``))
      problems.push(
        `${one.id}: ${one.decision} does not name it; the record that allows an exception says so`,
      );
  }
  return { refused, problems };
};

/** The decision records under `docs/decisions`, read by id (`D-401`): the text of `<area>/D-401-*.md`, or undefined. */
export const decisionReader = (root: string): ((id: string) => string | undefined) => {
  const files = new Map<string, string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const id = /^(D-\d+)-.*\.md$/.exec(entry.name)?.[1];
    if (entry.isFile() && id !== undefined) files.set(id, join(entry.parentPath, entry.name));
  }
  return (id) => {
    const file = files.get(id);
    return file === undefined ? undefined : readFileSync(file, 'utf8');
  };
};
