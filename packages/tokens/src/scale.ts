/**
 * Which tokens are off the proportional scale, and whether the debt list names exactly those (D-387).
 *
 * `model.ts` says a file is sound; this says whether each value sits on the ladder its family's `scale` declares.
 * A token off it is tolerated only while `scale-debt.json` names it at the value it has: a new one fails, and so
 * does an entry whose token has gone, moved onto the scale or changed, so the list can only get shorter until it is
 * empty. An alias is not judged: it adds no value, and its target is.
 */
import { isMotionException, type Model, type PlainToken } from './model';

export interface OffScale {
  /** `spacing`, `radius`, … or `text` for a text style, which is judged as a whole. */
  readonly family: string;
  /** The token's name; a text style by its utility, `text-body`. */
  readonly name: string;
  /** The value as judged: a token's literal, or a style's `size / line / tracking`. */
  readonly value: string;
}

/** A text style's line in px may round to its step's line within this: the ratios are written to four places. */
const LEADING_TOLERANCE_PX = 0.1;
/** Tracking in em compared as numbers: `0em` and `-0em` are one value. */
const SAME_EM = 1e-9;

const pxOf = (value: string): number => Number.parseFloat(value);
const msOf = (value: string): number => Number.parseInt(value, 10);
/** `14px / 22.4px / 0em`: rounded to a hundredth, as a person would read it. */
const round = (value: number): string => String(Math.round(value * 100) / 100);

export const offScale = (model: Model): readonly OffScale[] => {
  const { scale } = model;
  const found: OffScale[] = [];
  const judge = (
    family: string,
    tokens: readonly PlainToken[],
    onScale: (token: PlainToken) => boolean,
  ): void => {
    for (const token of tokens) {
      if (token.alias !== undefined || onScale(token)) continue;
      found.push({ family, name: token.name, value: token.value });
    }
  };
  const sizes = new Set(scale.type.steps.map((step) => step.size));
  const trackings = scale.type.steps.map((step) => step.tracking);
  const spacing = new Set([...scale.spacing.steps, scale.spacing.hairline]);
  const radius = new Set(scale.radius);
  const strokes = new Set([...scale.stroke.line, ...scale.stroke.icon]);
  const durations = new Set([0, ...scale.duration.steps, ...scale.duration.stagger]);

  judge('fontSize', model.fontSize, ({ value }) => sizes.has(pxOf(value)));
  judge('leading', model.leading, ({ value }) => pxOf(value) % scale.spacing.base === 0);
  judge('tracking', model.tracking, ({ value }) =>
    trackings.some((step) => Math.abs(step - Number.parseFloat(value)) < SAME_EM),
  );
  judge('spacing', model.spacing, ({ value }) => spacing.has(pxOf(value)));
  judge('radius', model.radius, ({ value }) => radius.has(pxOf(value)));
  // A box is a multiple of the grid; the micro step (a focus ring's 2px offset) is a step too.
  judge(
    'size',
    model.size,
    ({ value }) => pxOf(value) % scale.sizeGrid === 0 || scale.spacing.steps.includes(pxOf(value)),
  );
  judge('borderWidth', model.borderWidth, ({ value }) => strokes.has(pxOf(value)));
  judge(
    'duration',
    model.duration,
    ({ name, value }) => isMotionException(name) || durations.has(msOf(value)),
  );

  for (const style of model.text) {
    const size = pxOf(style.size);
    const line = size * style.leading;
    const tracking = Number.parseFloat(style.tracking);
    const step = scale.type.steps.find((each) => each.size === size);
    const onScale =
      step !== undefined &&
      step.leading.some((each) => Math.abs(each - line) <= LEADING_TOLERANCE_PX) &&
      Math.abs(step.tracking - tracking) < SAME_EM;
    if (onScale) continue;
    found.push({
      family: 'text',
      name: `text-${style.name}`,
      value: `${style.size} / ${round(line)}px / ${style.tracking}`,
    });
  }
  return found;
};

/** `scale-debt.json`'s `tokens`: each name off the scale, at the value it was listed with. */
export type Debt = Readonly<Record<string, string>>;

export const readDebt = (text: string): Debt => {
  const parsed: unknown = JSON.parse(text);
  const tokens =
    typeof parsed === 'object' && parsed !== null && 'tokens' in parsed ? parsed.tokens : undefined;
  if (
    typeof tokens !== 'object' ||
    tokens === null ||
    Array.isArray(tokens) ||
    !Object.values(tokens).every((value) => typeof value === 'string')
  ) {
    throw new Error('scale-debt.json: "tokens" must map each token name to its value');
  }
  return Object.fromEntries(Object.entries(tokens).map(([name, value]) => [name, String(value)]));
};

/** Every way the found tokens and the list disagree; none when the list is exactly the debt. */
export const debtProblems = (found: readonly OffScale[], debt: Debt): readonly string[] => {
  const problems: string[] = [];
  const byName = new Map(found.map((one) => [one.name, one]));
  for (const one of found) {
    const listed = debt[one.name];
    if (listed === undefined) {
      problems.push(
        `${one.name} (${one.value}) is off the scale and not on scale-debt.json: use a step, or ask for one (D-387)`,
      );
    } else if (listed !== one.value) {
      problems.push(
        `${one.name} is ${one.value} but scale-debt.json lists it at ${listed}: a debt moves only onto the scale`,
      );
    }
  }
  for (const name of Object.keys(debt)) {
    if (!byName.has(name)) {
      problems.push(
        `${name} is on scale-debt.json but no longer off the scale: remove it from the list`,
      );
    }
  }
  return problems;
};
