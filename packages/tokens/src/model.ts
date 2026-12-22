/**
 * `tokens.json` → a model that is known to be sound, or every reason it is not.
 *
 * Everything the generator emits and every test asserts about the visual system
 * starts here, so the judgement lives in one place: a value either becomes a
 * token or the build says why it did not. **All problems are reported at once**,
 * the way the configuration loader does it — a validator that stops at the first
 * error makes fixing a file a loop of one-line failures.
 *
 * What is refused, and why each is a rule rather than a taste:
 *
 * - **A colour in only some themes.** The design tool lets a missing theme inherit
 *   the first; this does not. Inheritance is how a light theme ships with one dark
 *   panel in it.
 * - **Spacing that is not a whole pixel.** Whether a step is on the ladder is the
 *   scale's question (`scale.ts`, D-387), answered against `scale` below, with the
 *   values that are not yet on it named in `scale-debt.json`.
 * - **A scale that broke its own rule.** A type step is the base times a power of
 *   the ratio (half powers make the second strand), a line height sits on the
 *   spacing grid, a spacing step is a multiple of the base (or the one micro step,
 *   half of it), and a ladder only climbs.
 * - **An alias that leaves its family,** or points at nothing: `{radius-2}` is a
 *   radius, so `radius-md` can follow it; a spacing step cannot.
 * - **A weight outside 400/500/600.** The system has no bold (`README` of the design
 *   system, `UX.md` §9); a 700 in the file is a 700 in the interface.
 * - **A motion longer than 300ms.** Motion follows the change and never delays it (`UX.md` §9, D-366): a layout move
 *   is the longest an interface transition may be; a celebration, a loop, a chart's reveal and a saved cell's fading
 *   fill are the exceptions.
 * - **A name that is not in its family's namespace.** `space-`, `radius-`,
 *   `shadow-`, `size-`, `z-`, `stroke-`, `duration-`, `easing-` belong to their
 *   families; a colour may not use them. Every name becomes one CSS custom
 *   property in one flat namespace, so a collision is a silent override.
 */
import { Value } from '@sinclair/typebox/value';
import { TokensFile } from './schema';

/** The only weights the system has, and the Tailwind name each gets. */
export const WEIGHTS = { 400: 'normal', 500: 'medium', 600: 'semibold' } as const;
export type Weight = keyof typeof WEIGHTS;

/** What each non-colour family's token names must start with. */
const PREFIX = {
  fontSize: 'text-',
  leading: 'leading-',
  tracking: 'tracking-',
  spacing: 'space-',
  radius: 'radius-',
  shadow: 'shadow-',
  size: 'size-',
  zIndex: 'z-',
  opacity: 'opacity-',
  angle: 'angle-',
  borderWidth: 'stroke-',
  duration: 'duration-',
  easing: 'easing-',
} as const;

/** A colour token may not take a name that belongs to another family, or to the type scale. */
const RESERVED = [...Object.values(PREFIX), 'text-', 'font-'];

/**
 * The longest transition the system allows, in ms: a layout move (`UX.md` §9's 250ms, D-366, on the D-387 scale). It was 200 while motion was
 * "effectively none"; a row or a card that changes place needs a little longer to be followed by the eye, and no more.
 */
const MAX_DURATION_MS = 300;

/**
 * The motions allowed to run longer: a celebration is an event, not an interface transition (D-261). The family is
 * `duration-celebrate` and what is named under it, under one and the same cap — five seconds, which a release's
 * confetti fits.
 */
const CELEBRATION_TOKEN = 'duration-celebrate';
/**
 * The loops that show something is still on its way: a skeleton's shimmer and an action button's waiting ring (buttons v1).
 * Slow on purpose; 0ms under reduced motion like every length but the calm fade, so the ring stands still and its words say it.
 */
const LOOP_TOKENS: ReadonlySet<string> = new Set(['duration-shimmer', 'duration-spin']);
const MAX_LOOP_MS = 2000;
const isCelebration = (name: string): boolean =>
  name === CELEBRATION_TOKEN || name.startsWith(`${CELEBRATION_TOKEN}-`);
const MAX_CELEBRATION_MS = 5000;
/**
 * A chart drawing itself in once, when its data first lands or its range changes (the Overview's dashboard, approved v1.5):
 * not a transition the person waits on, since the numbers are there from the first frame, and 0ms under reduced motion like
 * every duration. `duration-reveal-` and what is named under it, under one cap.
 */
const REVEAL_FAMILY = 'duration-reveal-';
const MAX_REVEAL_MS = 1000;
/**
 * A fill that marks what just changed and fades by itself: a List cell whose save the server took (the table spec §7, D-448).
 * The change is drawn at once and the fill only fades behind it, so nothing waits on it; 0ms under reduced motion like every
 * length but the calm fade. Named one by one, under one cap.
 */
const FADE_TOKENS: ReadonlySet<string> = new Set(['duration-save-fade']);
const MAX_FADE_MS = 1200;
/**
 * The whole of a moment: the short choreography that marks a flow passing from one step to the next (signing in, a decision
 * taken, work made done; #2233). The step is made first and the moment plays over it, a press or a key ends it at once, and it is
 * 0ms under reduced motion, so nothing waits on it. `duration-moment-` and what is named under it, under one cap.
 */
const MOMENT_FAMILY = 'duration-moment-';
const MAX_MOMENT_MS = 1000;

/**
 * The one length that stays under reduced motion: the plain fade that stands in for the left menu's moves there (left menu v1 §7,
 * D-376), since a change of place the eye is not shown at all is harder to follow than one that fades. Opacity only, nothing
 * slides.
 */
export const CALM_TOKEN = 'duration-calm';

/**
 * A motion the duration ladder does not judge: a celebration, a loop, a chart's reveal, a fading fill and a flow's moment are
 * events with caps of their own (above), not interface transitions.
 */
export const isMotionException = (name: string): boolean =>
  isCelebration(name) ||
  LOOP_TOKENS.has(name) ||
  FADE_TOKENS.has(name) ||
  name.startsWith(MOMENT_FAMILY) ||
  name.startsWith(REVEAL_FAMILY);

/** How far a power of the type ratio may sit from the whole pixel a step rounds it to. */
const STEP_ROUNDING_PX = 0.5;
/** How far a power may run either side of the base, in half powers: ±12 is six whole steps each way. */
const MAX_HALF_POWERS = 12;
/** A text style's line in px may round to its step's line within this: the ratios are written to four places. */
const LEADING_TOLERANCE_PX = 0.1;
/** The ratios a text style off its step's lines may take; a style on one of them is judged by the step (D-387). */
const MIN_LEADING_RATIO = 1.2;
const MAX_LEADING_RATIO = 1.7;

/** Whether a line of `line` px is one of the step's lines on the 4px grid. */
export const isStepLine = (step: TypeStep, line: number): boolean =>
  step.leading.some((each) => Math.abs(each - line) <= LEADING_TOLERANCE_PX);

/** The platform's `color-scheme` a theme is drawn in: Midnight is a dark theme. */
export const schemeOf = (theme: string): 'light' | 'dark' => (theme === 'light' ? 'light' : 'dark');

export interface Theme {
  readonly id: string;
  readonly name: string;
}

/** Where a colour's value in one theme came from: written there, or pointed at another token. */
export type ColorSource =
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'alias'; readonly target: string };

export interface ColorToken {
  readonly name: string;
  readonly usage: string;
  /** The value as written, per theme. Aliases stay aliases, so the output keeps the link. */
  readonly source: Readonly<Record<string, ColorSource>>;
  /** The value after following every alias, per theme: a literal colour. */
  readonly resolved: Readonly<Record<string, string>>;
  /** `fill`: a background and a border only — never a text colour (D-110). */
  readonly role: 'any' | 'fill';
}

export interface PlainToken {
  readonly name: string;
  /** The value after following an alias: a literal, always. */
  readonly value: string;
  readonly usage: string;
  /** The token of the same family this one points at (`radius-md` → `radius-2`); the output keeps the link. */
  readonly alias?: string;
}

/** One rung of the type ladder, resolved: the primitives' names and their values. */
export interface TypeStep {
  readonly token: string;
  readonly size: number;
  readonly leading: readonly number[];
  readonly tracking: number;
}

/** The scales (D-387), resolved to numbers: px, ms and em. */
export interface Scale {
  readonly type: {
    readonly base: number;
    readonly ratio: number;
    readonly steps: readonly TypeStep[];
  };
  readonly spacing: {
    readonly base: number;
    readonly steps: readonly number[];
    readonly hairline: number;
  };
  /** The radius ladder, the pill's 9999 among it when the ladder names it. */
  readonly radius: readonly number[];
  readonly sizeGrid: number;
  readonly stroke: { readonly line: readonly number[]; readonly icon: readonly number[] };
  readonly duration: { readonly steps: readonly number[]; readonly stagger: readonly number[] };
}

export interface ThemedToken {
  readonly name: string;
  readonly usage: string;
  readonly byTheme: Readonly<Record<string, string>>;
}

export interface TextStyle {
  readonly name: string;
  readonly group: string;
  readonly family: 'sans' | 'mono' | 'work';
  /** The size after following an alias: a px literal. */
  readonly size: string;
  /** The type step the size follows (`text-ui`), when it is written as one. */
  readonly sizeAlias?: string;
  readonly leading: number;
  readonly weight: Weight;
  readonly tracking: string;
  readonly usage: string;
  readonly sample: string;
}

export interface Model {
  readonly name: string;
  readonly themes: readonly Theme[];
  /** The first theme: the one `:root` carries when nothing chose. */
  readonly defaultTheme: string;
  readonly scale: Scale;
  readonly colors: readonly ColorToken[];
  readonly shadows: readonly ThemedToken[];
  readonly fontSize: readonly PlainToken[];
  readonly leading: readonly PlainToken[];
  readonly tracking: readonly PlainToken[];
  readonly spacing: readonly PlainToken[];
  readonly radius: readonly PlainToken[];
  readonly size: readonly PlainToken[];
  readonly zIndex: readonly PlainToken[];
  readonly opacity: readonly PlainToken[];
  readonly angle: readonly PlainToken[];
  readonly borderWidth: readonly PlainToken[];
  readonly duration: readonly PlainToken[];
  readonly easing: readonly PlainToken[];
  readonly fonts: { readonly sans: string; readonly mono: string; readonly work: string };
  readonly faces: readonly FontFace[];
  readonly text: readonly TextStyle[];
}

interface FontFace {
  readonly family: string;
  readonly weight: string;
  readonly file: string;
  readonly range: 'latin' | 'latin-ext';
}

export type Parsed =
  | { readonly ok: true; readonly model: Model }
  | { readonly ok: false; readonly problems: readonly string[] };

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;
const RGBA = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0|1|0?\.\d{1,3})\)$/;
const ALIAS = /^\{([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\}$/;
const PX = /^(\d+(?:\.\d+)?)px$/;
const MS = /^(\d+)ms$/;
const EM = /^-?\d*\.?\d+em$/;
const LENGTH = '(?:0|-?\\d+(?:\\.\\d+)?px)';
/** A line in the colour of the words it surrounds, at a share of their strength: a pill's inner edge (Projects polish v5.2). */
const CURRENT_SHARE = 'color-mix\\(in srgb, currentcolor \\d{1,2}%, transparent\\)';
const SHADOW_LAYER = `(?:inset )?${LENGTH} ${LENGTH} ${LENGTH} ${LENGTH} (?:#[0-9a-f]{6,8}|currentcolor|${CURRENT_SHARE}|rgba\\(\\d{1,3}, \\d{1,3}, \\d{1,3}, (?:0|1|0?\\.\\d{1,3})\\))`;
/** One layer, or several joined by ", ": a soft shadow is a contact line plus an ambient spread (D-362). */
const SHADOW = new RegExp(`^${SHADOW_LAYER}(?:, ${SHADOW_LAYER})*$`);
const BEZIER =
  /^cubic-bezier\((0|1|0?\.\d+), (-?\d+|-?\d*\.\d+), (0|1|0?\.\d+), (-?\d+|-?\d*\.\d+)\)$/;
const STACK = /^[A-Za-z0-9 ,"_-]+$/;

/**
 * A CSS `linear()` easing (a spring drawn as points, `UX.md` §9): at least two points, each a number (the curve may overshoot
 * past 1), each with at most one stop, a percentage between 0% and 100%, the stops never going back.
 */
const LINEAR_POINT = /^(-?\d*\.?\d+)(?: (\d*\.?\d+)%)?$/;
const isLinearCurve = (value: string): boolean => {
  const inner = /^linear\((.*)\)$/.exec(value)?.[1];
  if (inner === undefined) return false;
  const points = inner.split(',').map((point) => LINEAR_POINT.exec(point.trim()));
  if (points.length < 2 || points.some((point) => point === null)) return false;
  let last = 0;
  for (const point of points) {
    const stop = point?.[2];
    if (stop === undefined) continue;
    const at = Number(stop);
    if (at < last || at > 100) return false;
    last = at;
  }
  return true;
};

const isColorLiteral = (value: string): boolean => {
  if (HEX.test(value)) return true;
  const rgba = RGBA.exec(value);
  if (rgba === null) return false;
  return [rgba[1], rgba[2], rgba[3]].every((channel) => Number(channel) <= 255);
};

const px = (value: string): number | undefined => {
  const match = PX.exec(value);
  return match === null ? undefined : Number(match[1]);
};

const isWeight = (value: number): value is Weight => value in WEIGHTS;

const ms = (value: string): number | undefined => {
  const match = MS.exec(value);
  return match === null ? undefined : Number(match[1]);
};

const ascending = (values: readonly number[]): boolean =>
  values.every((value, index) => index === 0 || value > (values[index - 1] ?? value));

/**
 * The `scale` block, resolved through the primitives it names and checked against its own rule (D-387). A ladder that
 * names a token of another family, or nothing, is a problem; so is a type step that is not the base times a (half)
 * power of the ratio, a line height off the spacing grid, or a ladder that does not climb.
 */
const scaleOf = (
  written: TokensFile['scale'],
  families: Readonly<
    Record<'fontSize' | 'leading' | 'tracking' | 'spacing' | 'radius', readonly PlainToken[]>
  >,
  problem: (message: string) => void,
): Scale => {
  const valueOf = (family: keyof typeof families, name: string, where: string): string => {
    const found = families[family].find((token) => token.name === name);
    if (found === undefined) problem(`scale.${where}: "${name}" is not a ${family} token`);
    return found?.value ?? '';
  };
  const length = (value: string, where: string): number => {
    const n = px(value);
    if (n === undefined) problem(`scale.${where}: "${value}" is not a px length`);
    return n ?? 0;
  };
  const time = (value: string, where: string): number => {
    const n = ms(value);
    if (n === undefined) problem(`scale.${where}: "${value}" is not a whole number of ms`);
    return n ?? 0;
  };

  const spacingBase = length(written.spacing.base, 'spacing.base');
  const spacingSteps = written.spacing.steps.map((name) =>
    length(valueOf('spacing', name, 'spacing.steps'), 'spacing.steps'),
  );
  for (const step of spacingSteps) {
    if (step % spacingBase !== 0 && step !== spacingBase / 2) {
      problem(
        `scale.spacing: ${String(step)}px is neither a multiple of the ${String(spacingBase)}px base nor its half`,
      );
    }
  }
  if (!ascending(spacingSteps)) problem('scale.spacing: the ladder must climb');
  const hairline = length(
    valueOf('spacing', written.spacing.hairline, 'spacing.hairline'),
    'spacing.hairline',
  );

  const typeBase = length(written.type.base, 'type.base');
  const { ratio } = written.type;
  /** Is `size` the base times a power of the ratio, rounded: whole powers, or half powers on the second strand? */
  const onRatio = (size: number, second: boolean): boolean => {
    for (let half = -MAX_HALF_POWERS; half <= MAX_HALF_POWERS; half += 1) {
      if (half % 2 !== 0 && !second) continue;
      const exact = typeBase * ratio ** (half / 2);
      if (Math.abs(exact - size) <= STEP_ROUNDING_PX && Math.round(exact) === size) return true;
    }
    return false;
  };
  for (const name of written.type.second) {
    if (!written.type.steps.some((step) => step.size === name))
      problem(`scale.type.second: "${name}" is not a step of the ladder`);
  }
  const steps = written.type.steps.map((step): TypeStep => {
    const size = length(valueOf('fontSize', step.size, 'type.steps'), 'type.steps');
    const second = written.type.second.includes(step.size);
    if (!onRatio(size, second)) {
      problem(
        `scale.type: ${String(size)}px is not ${String(typeBase)}px times a ${second ? 'half ' : ''}power of ${String(ratio)}, rounded`,
      );
    }
    const leadings = step.leading.map((name) =>
      length(valueOf('leading', name, 'type.steps'), 'type.steps'),
    );
    for (const line of leadings) {
      if (line % spacingBase !== 0 || line < size) {
        problem(
          `scale.type: ${String(size)}px's line height ${String(line)}px is not on the ${String(spacingBase)}px grid at or above its size`,
        );
      }
    }
    const trackingValue = valueOf('tracking', step.tracking, 'type.steps');
    return {
      token: step.size,
      size,
      leading: leadings,
      tracking: Number.parseFloat(trackingValue) || 0,
    };
  });
  if (!ascending(steps.map((step) => step.size))) problem('scale.type: the ladder must climb');

  const radius = written.radius.steps.map((name) =>
    length(valueOf('radius', name, 'radius.steps'), 'radius.steps'),
  );
  if (!ascending(radius)) problem('scale.radius: the ladder must climb');

  const lengths = (values: readonly string[], where: string): readonly number[] =>
    values.map((value) => length(value, where));
  const times = (values: readonly string[], where: string): readonly number[] =>
    values.map((value) => time(value, where));
  return {
    type: { base: typeBase, ratio, steps },
    spacing: { base: spacingBase, steps: spacingSteps, hairline },
    radius,
    sizeGrid: length(written.size.grid, 'size.grid'),
    stroke: {
      line: lengths(written.stroke.line, 'stroke.line'),
      icon: lengths(written.stroke.icon, 'stroke.icon'),
    },
    duration: {
      steps: times(written.duration.steps, 'duration.steps'),
      stagger: times(written.duration.stagger, 'duration.stagger'),
    },
  };
};

/**
 * Judge a parsed `tokens.json`. `raw` is whatever `JSON.parse` returned: nothing
 * about it is trusted until the schema has said so.
 */
export const parseTokens = (raw: unknown): Parsed => {
  if (!Value.Check(TokensFile, raw)) {
    const problems = [...Value.Errors(TokensFile, raw)]
      .slice(0, 25)
      .map((error) => `${error.path === '' ? '(root)' : error.path}: ${error.message}`);
    return { ok: false, problems };
  }
  const file = raw;
  const problems: string[] = [];
  const problem = (message: string): void => {
    problems.push(message);
  };

  // ---- names: one flat namespace --------------------------------------------------
  const seen = new Map<string, string>();
  const claim = (name: string, where: string): void => {
    const first = seen.get(name);
    if (first !== undefined) problem(`${where}: "${name}" is already a ${first} token`);
    else seen.set(name, where);
  };

  // ---- themes ----------------------------------------------------------------------
  const themes = file.color.themes;
  const themeIds = themes.map((theme) => theme.id);
  if (new Set(themeIds).size !== themeIds.length) problem('color.themes: ids must be unique');
  const defaultTheme = themeIds[0] ?? '';
  // The id says which of the platform's two `color-scheme`s makes scrollbars and form controls
  // follow the theme (`schemeOf`), so it can only be one this knows: black, light, or Midnight.
  for (const id of themeIds) {
    if (id !== 'dark' && id !== 'light' && id !== 'midnight') {
      problem(`color.themes: "${id}" must be "dark", "light" or "midnight"`);
    }
  }

  // ---- colours ---------------------------------------------------------------------
  const writtenByName = new Map<string, Readonly<Record<string, ColorSource>>>();
  for (const token of file.color.tokens) {
    claim(token.name, 'color');
    const reserved = RESERVED.find((prefix) => token.name.startsWith(prefix));
    if (reserved !== undefined) {
      problem(`color "${token.name}": the prefix "${reserved}" belongs to another family`);
    }
    const written: Record<string, ColorSource> = {};
    const value = token.value;
    const perTheme: Record<string, string> =
      typeof value === 'string' ? Object.fromEntries(themeIds.map((id) => [id, value])) : value;
    if (typeof value !== 'string') {
      const given = Object.keys(value);
      const missing = themeIds.filter((id) => !given.includes(id));
      const extra = given.filter((id) => !themeIds.includes(id));
      if (missing.length > 0) {
        problem(
          `color "${token.name}": no value for theme ${missing.join(', ')} (a theme never inherits)`,
        );
      }
      if (extra.length > 0) problem(`color "${token.name}": unknown theme ${extra.join(', ')}`);
    } else if (!ALIAS.test(value)) {
      problem(
        `color "${token.name}": one string for every theme must be an alias like {accent}; a colour is written per theme`,
      );
    }
    for (const id of themeIds) {
      const text = perTheme[id];
      if (text === undefined) continue;
      const alias = ALIAS.exec(text);
      if (alias !== null) {
        written[id] = { kind: 'alias', target: alias[1] ?? '' };
      } else if (isColorLiteral(text)) {
        written[id] = { kind: 'literal', value: text };
      } else {
        problem(
          `color "${token.name}" (${id}): "${text}" is not #rrggbb, #rrggbbaa (lower case), rgba() or an alias`,
        );
      }
    }
    writtenByName.set(token.name, written);
  }

  const resolve = (name: string, theme: string, trail: readonly string[]): string | undefined => {
    const source = writtenByName.get(name)?.[theme];
    if (source === undefined) return undefined;
    if (source.kind === 'literal') return source.value;
    if (trail.includes(source.target)) {
      problem(`color "${name}" (${theme}): alias cycle ${[...trail, source.target].join(' → ')}`);
      return undefined;
    }
    if (!writtenByName.has(source.target)) {
      problem(`color "${name}" (${theme}): alias {${source.target}} is not a colour token`);
      return undefined;
    }
    return resolve(source.target, theme, [...trail, source.target]);
  };

  const colors: ColorToken[] = [];
  for (const token of file.color.tokens) {
    const resolved: Record<string, string> = {};
    for (const id of themeIds) {
      const value = resolve(token.name, id, [token.name]);
      if (value !== undefined) resolved[id] = value;
    }
    colors.push({
      name: token.name,
      usage: token.usage,
      source: writtenByName.get(token.name) ?? {},
      resolved,
      role: token.role ?? 'any',
    });
  }

  // ---- plain families --------------------------------------------------------------
  /**
   * A family's tokens with every alias followed. An alias points at a literal of its own family, one hop: a role
   * (`radius-md`) names a primitive (`radius-2`), and a primitive is a value.
   */
  const plain = (
    family: keyof typeof PREFIX,
    tokens: readonly PlainToken[],
    check: (token: PlainToken) => string | undefined,
  ): readonly PlainToken[] => {
    const written = new Map(tokens.map((token) => [token.name, token.value]));
    const resolved: PlainToken[] = [];
    for (const token of tokens) {
      claim(token.name, family);
      if (!token.name.startsWith(PREFIX[family])) {
        problem(`${family} "${token.name}": must start with "${PREFIX[family]}"`);
      }
      const alias = ALIAS.exec(token.value)?.[1];
      const target = alias === undefined ? token.value : written.get(alias);
      if (alias !== undefined && target === undefined) {
        problem(`${family} "${token.name}": alias {${alias}} is not a ${family} token`);
        continue;
      }
      if (alias !== undefined && target !== undefined && ALIAS.test(target)) {
        problem(
          `${family} "${token.name}": alias {${alias}} is an alias; point at its value's token`,
        );
        continue;
      }
      const one: PlainToken = {
        name: token.name,
        value: target ?? token.value,
        usage: token.usage,
        ...(alias === undefined ? {} : { alias }),
      };
      const reason = check(one);
      if (reason !== undefined) problem(`${family} "${token.name}": ${reason}`);
      resolved.push(one);
    }
    return resolved;
  };

  const fontSize = plain('fontSize', file.fontSize.tokens, ({ value }) => {
    const n = px(value);
    return n === undefined || n < 8 || n > 32 || (n * 2) % 1 !== 0
      ? `"${value}" is not 8px to 32px in half pixels`
      : undefined;
  });
  const leading = plain('leading', file.leading.tokens, ({ value }) => {
    const n = px(value);
    return n === undefined || !Number.isInteger(n) || n < 8 || n > 48
      ? `"${value}" is not a whole 8px to 48px`
      : undefined;
  });
  const tracking = plain('tracking', file.tracking.tokens, ({ value }) =>
    EM.test(value) ? undefined : `"${value}" is not in em`,
  );
  const spacing = plain('spacing', file.spacing.tokens, ({ value }) => {
    const n = px(value);
    // Zero is a step: `p-0`, `m-0` and `inset-0` exist only if the scale has one. Whether a step is on the ladder is
    // the scale's to say (`scale.ts`); a fraction of a pixel is never a step.
    if (n === undefined) return `"${value}" is not a px length`;
    return Number.isInteger(n) ? undefined : `${value} is not a whole pixel`;
  });
  const radius = plain('radius', file.radius.tokens, ({ name, value }) => {
    const n = px(value);
    if (n === undefined || n <= 0) return `"${value}" is not a positive px length`;
    if (name === 'radius-pill') return n === 9999 ? undefined : 'the full radius is 9999px';
    return n <= 16 ? undefined : `${value} is a pill, and only radius-pill may be one`;
  });
  const size = plain('size', file.size.tokens, ({ value }) => {
    const n = px(value);
    return n === undefined || n <= 0 ? `"${value}" is not a positive px length` : undefined;
  });
  const borderWidth = plain('borderWidth', file.borderWidth.tokens, ({ value }) => {
    // Whole pixels, except an icon's stroke, which is drawn in the icon's 24-unit grid.
    const n = /^\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : undefined;
    return n === undefined || n < 1 || n > 4 ? `"${value}" is not 1px to 4px` : undefined;
  });
  const duration = plain('duration', file.duration.tokens, (token) => {
    const { value } = token;
    const match = MS.exec(value);
    if (match === null) return `"${value}" is not a whole number of ms`;
    const limit = isCelebration(token.name)
      ? MAX_CELEBRATION_MS
      : LOOP_TOKENS.has(token.name)
        ? MAX_LOOP_MS
        : FADE_TOKENS.has(token.name)
          ? MAX_FADE_MS
          : token.name.startsWith(REVEAL_FAMILY)
            ? MAX_REVEAL_MS
            : token.name.startsWith(MOMENT_FAMILY)
              ? MAX_MOMENT_MS
              : MAX_DURATION_MS;
    return Number(match[1]) <= limit
      ? undefined
      : `${value} is longer than the ${String(limit)}ms motion allows (UX §9)`;
  });
  const easing = plain('easing', file.easing.tokens, ({ value }) =>
    BEZIER.test(value) || isLinearCurve(value)
      ? undefined
      : `"${value}" is not cubic-bezier(x1, y1, x2, y2) with x in [0, 1], nor a linear(…) curve of numbers whose stops run in order from 0% to 100%`,
  );
  const zIndex = plain('zIndex', file.zIndex.tokens, ({ value }) =>
    /^(0|[1-9]\d{0,3})$/.test(value) ? undefined : `"${value}" is not a whole number`,
  );
  const layers = zIndex.map((token) => Number(token.value));
  layers.forEach((layer, index) => {
    const before = layers[index - 1];
    if (before !== undefined && layer <= before) {
      problem(
        `zIndex "${zIndex[index]?.name ?? ''}": layers go from lowest to highest, and no two share a value`,
      );
    }
  });

  // A share from 0 to 1 in hundredths, as `opacity` takes it: no percent, no third place no eye tells apart.
  const opacity = plain('opacity', file.opacity.tokens, ({ value }) =>
    /^(?:0(?:\.\d{1,2})?|1)$/.test(value)
      ? undefined
      : `"${value}" is not a share from 0 to 1 in hundredths`,
  );

  // A slope or a turn, in degrees or whole turns: a texture's diagonal, a chart's start, a spinner's revolution.
  const angle = plain('angle', file.angle.tokens, ({ value }) =>
    /^(?:-?\d{1,3}deg|\d(?:\.\d{1,2})?turn)$/.test(value)
      ? undefined
      : `"${value}" is not an angle in whole degrees or turns`,
  );

  // ---- shadows (themed) ------------------------------------------------------------
  const shadows: ThemedToken[] = [];
  for (const token of file.shadow.tokens) {
    claim(token.name, 'shadow');
    if (!token.name.startsWith(PREFIX.shadow)) {
      problem(`shadow "${token.name}": must start with "${PREFIX.shadow}"`);
    }
    const value = token.value;
    const byTheme: Record<string, string> =
      typeof value === 'string' ? Object.fromEntries(themeIds.map((id) => [id, value])) : value;
    if (typeof value !== 'string') {
      const given = Object.keys(value).sort().join(',');
      if (given !== [...themeIds].sort().join(',')) {
        problem(`shadow "${token.name}": needs exactly the themes ${themeIds.join(', ')}`);
      }
    }
    for (const [id, text] of Object.entries(byTheme)) {
      if (!SHADOW.test(text))
        problem(`shadow "${token.name}" (${id}): "${text}" is not "x y blur spread colour"`);
    }
    shadows.push({ name: token.name, usage: token.usage, byTheme });
  }

  // ---- type ------------------------------------------------------------------------
  for (const [key, stack] of Object.entries(file.type.families)) {
    if (!STACK.test(stack))
      problem(`type.families.${key}: only letters, digits, spaces, commas and quotes`);
    const generic = key === 'mono' ? 'monospace' : 'sans-serif';
    if (!stack.endsWith(generic))
      problem(`type.families.${key}: must end with the generic ${generic}`);
    if ((stack.match(/"/g) ?? []).length % 2 !== 0)
      problem(`type.families.${key}: unbalanced quotes`);
  }
  const colorNames = new Set(file.color.tokens.map((token) => token.name));
  const styleNames = new Set<string>();
  const text: TextStyle[] = [];
  const lines: {
    readonly name: string;
    readonly size: number | undefined;
    readonly ratio: number;
  }[] = [];
  for (const group of file.type.groups) {
    for (const style of group.styles) {
      if (styleNames.has(style.name)) problem(`type style "${style.name}": defined twice`);
      styleNames.add(style.name);
      // `text-ink` would be both a colour and a type style.
      if (colorNames.has(style.name))
        problem(`type style "${style.name}": the same name as a colour`);
      // `text-label` is the style's utility: a type step of that name would be a second meaning for one class.
      if (seen.has(`text-${style.name}`))
        problem(`type style "${style.name}": text-${style.name} is already a token`);
      const sizeAlias = ALIAS.exec(style.fontSize)?.[1];
      const sizeValue =
        sizeAlias === undefined
          ? style.fontSize
          : fontSize.find((step) => step.name === sizeAlias)?.value;
      if (sizeAlias !== undefined && sizeValue === undefined) {
        problem(`type style "${style.name}": alias {${sizeAlias}} is not a fontSize token`);
      }
      const size = px(sizeValue ?? '');
      // Below 11px only a figure that is never read as a sentence: the rail badge's count and a small face's initials
      // (approved design, 2026-11-30).
      if (size === undefined || size < 8 || size > 32 || (size * 2) % 1 !== 0) {
        problem(
          `type style "${style.name}": font size "${style.fontSize}" is not 8px to 32px in half pixels`,
        );
      }
      lines.push({ name: style.name, size, ratio: style.lineHeight });
      if (!isWeight(style.fontWeight)) {
        problem(
          `type style "${style.name}": weight ${String(style.fontWeight)} is not 400, 500 or 600`,
        );
      }
      if (style.letterSpacing !== undefined && !EM.test(style.letterSpacing)) {
        problem(`type style "${style.name}": letter spacing "${style.letterSpacing}" is not in em`);
      }
      if (isWeight(style.fontWeight) && sizeValue !== undefined) {
        text.push({
          name: style.name,
          group: group.name,
          family: group.family,
          size: sizeValue,
          ...(sizeAlias === undefined ? {} : { sizeAlias }),
          leading: style.lineHeight,
          weight: style.fontWeight,
          tracking: style.letterSpacing ?? '0em',
          usage: style.usage,
          sample: style.sample,
        });
      }
    }
  }

  const scale = scaleOf(file.scale, { fontSize, leading, tracking, spacing, radius }, problem);
  // 14px on 24px is 1.7143: a line the step names may pass the ratio band, which still holds every other style.
  for (const { name, size, ratio } of lines) {
    const step = scale.type.steps.find((each) => each.size === size);
    if (step !== undefined && size !== undefined && isStepLine(step, size * ratio)) continue;
    if (ratio < MIN_LEADING_RATIO || ratio > MAX_LEADING_RATIO) {
      problem(`type style "${name}": line height ${String(ratio)} is not 1.2 to 1.7`);
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    model: {
      name: file.name,
      themes,
      defaultTheme,
      scale,
      colors,
      shadows,
      fontSize,
      leading,
      tracking,
      spacing,
      radius,
      size,
      zIndex,
      opacity,
      angle,
      borderWidth,
      duration,
      easing,
      fonts: file.type.families,
      faces: file.type.fonts,
      text,
    },
  };
};
