/**
 * What the weekly run of the mutations has to say (`mutations.yml`): how many entries of how many were tried, which parts
 * broke off, what was not tried, and what was not caught.
 *
 * **It starts from the list and not from the reports.** Every entry of a part is owed a verdict, and one without is said to
 * be untried: a part whose machine is lost writes nothing, and a report made only of what was written calls that clean.
 * What a part found is read from its job's log, which GitHub keeps where a lost machine uploads no file.
 */
import { shardOf } from './mutation-selection';
import { OUTCOMES, acceptable, type Mutation, type Outcome } from './mutate';

export interface Part {
  readonly index: number;
  /** How GitHub says the job ended. */
  readonly conclusion: string;
  readonly url: string;
  /** The ids this part was to try, in their order. */
  readonly entries: readonly string[];
  /** `undefined` when it could not be read. */
  readonly log: string | undefined;
}

/** The jobs of a run, as GitHub's API lists them, as far as they are read here. */
interface Jobs {
  readonly jobs: readonly {
    readonly id: number;
    readonly name: string;
    readonly conclusion: string | null;
    readonly html_url: string;
  }[];
}

/** The parts of a run, each with the entries that fell to it, divided here as the run divided them. */
export const partsOf = async (
  listed: unknown,
  byArea: Readonly<Record<string, readonly Mutation[]>>,
  logOf: (job: number) => Promise<string | undefined>,
): Promise<Part[]> => {
  const parts = (listed as Jobs).jobs.flatMap((job) => {
    const index = /^shard \((\d+)\)$/.exec(job.name)?.[1];
    return index === undefined ? [] : [{ job, index: Number(index) }];
  });
  if (parts.length === 0) throw new Error('the run has no job named `shard (<index>)`');
  const read: Part[] = [];
  // One request at a time, as GitHub asks.
  for (const { job, index } of parts.toSorted((a, b) => a.index - b.index)) {
    read.push({
      index,
      conclusion: job.conclusion ?? 'not ended',
      url: job.html_url,
      entries: shardOf(byArea, index, parts.length).map((entry) => entry.id),
      log: await logOf(job.id),
    });
  }
  return read;
};

interface Found {
  readonly outcome: Outcome;
  readonly line: string;
  readonly detail: string;
}

/** What one part's log says of its own entries, and the entry it had begun when the log ends. */
interface Reading {
  readonly part: Part;
  readonly found: ReadonlyMap<string, Found>;
  /** Its entries without any verdict. */
  readonly silent: readonly string[];
  readonly endedAt: string | undefined;
}

/** A line of the run, behind the time GitHub writes before each. */
const LINE = new RegExp(`^(?:\\S+Z )?((testing|${OUTCOMES.join('|')}) +(\\S+)(?: — (.*))?)$`);

const readPart = (part: Part): Reading => {
  const owed = new Set(part.entries);
  const found = new Map<string, Found>();
  let begun: string | undefined;
  for (const text of (part.log ?? '').split(/\r?\n/)) {
    const [, line = '', word, id = '', detail = ''] = LINE.exec(text) ?? [];
    if (!owed.has(id)) continue;
    if (word === 'testing') begun = id;
    else found.set(id, { outcome: word as Outcome, line, detail });
  }
  const silent = part.entries.filter((id) => !found.has(id));
  return {
    part,
    found,
    silent,
    endedAt: begun === undefined || found.has(begun) ? undefined : begun,
  };
};

/** GitHub refuses a body over 65,536 characters; what is left out is counted. */
const BODY_MAX_CHARS = 60_000;

const counted = (count: number, one: string, many = `${one}s`): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/** Entries by area, an area that is wholly among them by its name alone. */
const byArea = (
  ids: readonly string[],
  areas: Readonly<Record<string, readonly { readonly id: string }[]>>,
): { readonly names: readonly string[]; readonly lines: readonly string[] } => {
  const wanted = new Set(ids);
  const touched = Object.entries(areas).flatMap(([name, entries]) => {
    const here = entries.filter((entry) => wanted.has(entry.id));
    return here.length === 0 ? [] : [{ name, here, all: entries.length }];
  });
  return {
    names: touched.map((area) => area.name),
    lines: touched.map(({ name, here, all }) =>
      here.length === all
        ? `- \`${name}\`: all ${String(all)}`
        : `- \`${name}\`: ${String(here.length)} of ${String(all)}: ${here.map((entry) => entry.id).join(', ')}`,
    ),
  };
};

const brokeOff = ({ part, silent, endedAt }: Reading): string => {
  const had = part.entries.length - silent.length;
  const where =
    part.log === undefined
      ? 'its log could not be read'
      : endedAt === undefined
        ? 'no entry had been begun, or none was left open'
        : `the last it began is \`${endedAt}\``;
  return `- [part ${String(part.index)}](${part.url}): ${String(had)} of ${String(part.entries.length)} have a verdict; ${where}`;
};

/** The text for the tracking issue and the run's summary, and whether there is nothing in it to mend. */
export const weeklyReport = (
  parts: readonly Part[],
  areas: Readonly<Record<string, readonly { readonly id: string }[]>>,
  runUrl: string,
): { readonly clean: boolean; readonly body: string } => {
  const readings = parts.map(readPart);
  const found = readings.flatMap((reading) => [...reading.found.values()]);
  const fallen = readings.flatMap((reading) =>
    [...reading.found].filter(([, { outcome }]) => outcome === 'untried'),
  );
  const silent = readings.flatMap((reading) => reading.silent);
  const untried = [...silent, ...fallen.map(([id]) => id)];
  const owed = parts.reduce((sum, part) => sum + part.entries.length, 0);
  const failing = found.filter(
    (entry) => !acceptable([entry]) && entry.outcome !== 'untried' && entry.outcome !== 'caught',
  );
  const redWithoutReason = readings.filter(
    ({ part, silent: none, found: all }) =>
      part.conclusion !== 'success' && none.length === 0 && acceptable([...all.values()]),
  );
  const clean = untried.length === 0 && failing.length === 0 && redWithoutReason.length === 0;

  const tried = owed - untried.length;
  const count = (outcome: Outcome): number =>
    found.filter((entry) => entry.outcome === outcome).length;
  const lines = [
    `**Türkçe:** Haftalık mutasyon koşusu: ${String(owed)} kaydın ${String(tried)} tanesi denendi, ${String(untried.length)} tanesi denenmedi; denenenlerden ${String(failing.length)} tanesi düzeltme istiyor.`,
    '',
    `The [weekly run of the mutations](${runUrl}) tried **${String(tried)} of ${counted(owed, 'entry', 'entries')}**: ` +
      `${String(count('caught'))} caught, ${String(count('survived'))} survived, ${String(count('timed-out'))} timed out, ` +
      `${String(count('out-of-memory'))} out of memory, ${String(count('stale'))} stale, ${String(count('equivalent'))} equivalent. ` +
      `**${String(untried.length)} not tried**, which says nothing of them: none is counted as caught.`,
  ];

  if (failing.length > 0) {
    lines.push(
      '',
      '### To mend',
      '',
      'Mend the entry, or the test that stopped catching it; `bun run mutate <id>` reproduces one.',
      '',
      '```',
      ...failing.map((entry) => entry.line),
      '```',
    );
  }

  const broken = readings.filter((reading) => reading.silent.length > 0);
  if (broken.length > 0) {
    lines.push(
      '',
      '### Parts that broke off',
      '',
      'What a part had begun when it ended is where to look first: a mutation can take the machine down.',
      '',
      ...broken.map(brokeOff),
    );
  }

  const reasons = new Map<string, number>();
  for (const [, { detail }] of fallen) reasons.set(detail, (reasons.get(detail) ?? 0) + 1);
  if (reasons.size > 0) {
    lines.push(
      '',
      '### Tests that fall without a mutation',
      '',
      ...[...reasons].map(
        ([why, entries]) => `- ${why}: ${counted(entries, 'entry', 'entries')} not tried`,
      ),
    );
  }

  if (redWithoutReason.length > 0) {
    lines.push(
      '',
      '### Parts that ended red with every entry in order',
      '',
      ...redWithoutReason.map(
        ({ part }) => `- [part ${String(part.index)}](${part.url}): ${part.conclusion}`,
      ),
    );
  }

  if (untried.length > 0) {
    const { names, lines: areaLines } = byArea(untried, areas);
    lines.push(
      '',
      '### Not tried',
      '',
      'Once the cause is mended, these areas alone: ' +
        `\`gh workflow run mutations.yml -f areas=${names.join(',')}\``,
      '',
      ...areaLines,
    );
  }

  const whole = `${lines.join('\n')}\n`;
  const body =
    whole.length <= BODY_MAX_CHARS
      ? whole
      : `${whole.slice(0, whole.lastIndexOf(',', BODY_MAX_CHARS))}, and more: the list is too long for an issue\n`;
  return { clean, body };
};
