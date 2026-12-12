/**
 * `docs/design/tokens.md`: the scales, their primitives, the roles that alias them, the text styles and what is still
 * off the scale, written from the model (D-387). Generated, so it cannot say a thing the file does not; `tokens:check`
 * fails when the committed page differs. Deterministic for the same reason the CSS is.
 */
import type { Exception } from './exceptions';
import type { Model, PlainToken } from './model';
import { offScale } from './scale';

const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const code = (text: string): string => `\`${text}\``;

/** `^-1`, `^0.5`: which power of the ratio a step is, the half powers being the second strand. */
const powerOf = (model: Model, size: number): string => {
  const { base, ratio } = model.scale.type;
  // A whole power first: a half power only names a step the whole ones cannot.
  for (const step of [1, 2]) {
    for (let half = -12; half <= 12; half += step === 1 ? 2 : 1) {
      if (Math.round(base * ratio ** (half / 2)) === size) return `^${String(half / 2)}`;
    }
  }
  return '—';
};

const aliases = (model: Model): readonly (readonly string[])[] => {
  const families: readonly (readonly [string, readonly PlainToken[]])[] = [
    ['radius', model.radius],
    ['size', model.size],
    ['spacing', model.spacing],
  ];
  const plain = families.flatMap(([family, tokens]) =>
    tokens
      .filter((token) => token.alias !== undefined)
      .map((token) => [code(token.name), family, code(token.alias ?? ''), token.value]),
  );
  const styles = model.text
    .filter((style) => style.sizeAlias !== undefined)
    .map((style) => [
      code(`text-${style.name}`),
      'text style size',
      code(style.sizeAlias ?? ''),
      style.size,
    ]);
  return [...plain, ...styles];
};

export const emitDocs = (model: Model, exceptions: readonly Exception[]): string => {
  const { scale } = model;
  const off = offScale(model);
  const offNames = new Set(off.map((one) => one.name));
  const stylesOn = (size: number): string =>
    model.text
      .filter((style) => Number.parseFloat(style.size) === size)
      .map((style) => style.name)
      .join(', ');
  const sections = [
    '# Design tokens',
    '',
    '> Generated from `packages/tokens/tokens.json` by `bun run tokens:generate`; `bun run tokens:check` fails when',
    '> this page differs. Do not edit it: change the source. Why the scales are what they are: D-387 and D-97.',
    '',
    '## Type',
    '',
    `Base ${String(scale.type.base)}px, ratio ${String(scale.type.ratio)} (a Major Second). A step is the base times a whole`,
    'power of the ratio, rounded; the second strand (half powers) gives two steps. Line heights sit on the',
    `${String(scale.spacing.base)}px grid.`,
    '',
    table(
      ['Step', 'px', 'Power', 'Line heights (px)', 'Tracking (em)', 'Text styles on this size'],
      scale.type.steps.map((step) => [
        code(step.token),
        String(step.size),
        powerOf(model, step.size),
        step.leading.map(String).join(' / '),
        String(step.tracking),
        stylesOn(step.size),
      ]),
    ),
    '',
    '## Spacing',
    '',
    `Base ${String(scale.spacing.base)}px. \`space-N\` is N × ${String(scale.spacing.base)}px; the one micro step is half the base, and`,
    `\`space-hair\` (${String(scale.spacing.hairline)}px) is for border compensation only.`,
    '',
    table(
      ['px', '× base'],
      scale.spacing.steps.map((px) => [String(px), String(px / scale.spacing.base)]),
    ),
    '',
    '## Radius, sizes, strokes and motion',
    '',
    table(
      ['Family', 'Allowed'],
      [
        ['Radius (px)', scale.radius.map(String).join(' · ')],
        ['Size', `a multiple of ${String(scale.sizeGrid)}px`],
        ['Line width (px)', scale.stroke.line.map(String).join(' · ')],
        ['Icon stroke (px)', scale.stroke.icon.map(String).join(' · ')],
        ['Duration (ms)', scale.duration.steps.map(String).join(' · ')],
        ['Stagger (ms)', scale.duration.stagger.map(String).join(' · ')],
      ],
    ),
    '',
    'A celebration, a loop and a chart’s reveal have caps of their own and are not judged by the duration ladder.',
    '',
    '## Roles and the names that alias a primitive',
    '',
    'A role is re-valued by pointing it at another primitive; nothing is renumbered.',
    '',
    table(['Name', 'Family', 'Points at', 'Value'], aliases(model)),
    '',
    '## Text styles',
    '',
    table(
      ['Style', 'Size', 'Line height', 'Weight', 'Tracking', 'On the scale'],
      model.text.map((style) => [
        code(`text-${style.name}`),
        style.size,
        String(style.leading),
        String(style.weight),
        style.tracking,
        offNames.has(`text-${style.name}`) ? 'no' : 'yes',
      ]),
    ),
    '',
    '## Off the scale',
    '',
    `${String(off.length)} tokens, each listed at its value in \`packages/tokens/scale-debt.json\`, a list that only shrinks or`,
    'moves toward the scale. A use of one is reported by `bun run design:report`, not refused (D-401).',
    '',
    table(
      ['Token', 'Family', 'Value'],
      off.map((one) => [code(one.name), one.family, one.value]),
    ),
    '',
    '## Named exceptions',
    '',
    `${String(exceptions.length)} exceptions in \`packages/tokens/exceptions.json\`, the only way past a hard design gate (D-401): a raw`,
    'value, a place the scanner cannot read, a contrast under its floor. Each names its sites by content, its value, why, and the',
    'record that allows it and names it.',
    '',
    table(
      ['Exception', 'Gate', 'Value', 'Why', 'Record', 'Sites'],
      exceptions.map((one) => [
        code(one.id),
        one.gate,
        one.value.replaceAll('|', '\\|'),
        one.reason.replaceAll('|', '\\|'),
        one.decision,
        String(one.sites.length),
      ]),
    ),
    '',
    ...exceptions.flatMap((one) => [
      `### \`${one.id}\``,
      '',
      ...one.sites.map((site) => `- ${code(site.replaceAll('`', "'"))}`),
      '',
    ]),
  ];
  return sections.join('\n');
};
