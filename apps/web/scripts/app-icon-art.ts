/**
 * The Purlay mark as the pictures of the web application draw it (D-485). Pure functions, so that
 * `scripts/app-icons.ts` writes the pictures and the tests beside them can require that what is committed is
 * exactly what these make: a hand edit of a picture, or a new mark that was not drawn again, fails there.
 *
 * The mark is the owner's artwork, one drawing in two sets of colours: `public/purlay-mark.svg` for a light
 * ground and `public/purlay-mark-dark.svg` for a dark one. An installed application's picture puts the first
 * on a light ground of its own. A tab's icon is sixteen pixels wide, where gradients turn to mud: it is the
 * owner's small drawing of the mark, in three flat colours, with no ground, and it follows the browser's scheme.
 */

/** The ground of an installed application's picture, from its top edge to its bottom one. */
const GROUND = { top: '#ffffff', bottom: '#eef4fc' } as const;

/** The ground's corner radius in the 1024 box, where the picture carries its own shape. */
const RADIUS = 230;

/** How far right of the middle the mark stands on its ground: the P is heavier on its left. */
const NUDGE = 16;

/**
 * How large the mark is drawn where a launcher may cut the picture to its own shape: within a maskable
 * picture's safe zone, a circle of 80 percent, with room to spare. `src/app-icons.test.ts` measures it.
 */
export const MASKABLE_SCALE = 0.8;

/** The small mark in its 32 box, back to front, each shape in its colour on a light tab strip and on a dark one. */
const SMALL_MARK = [
  {
    name: 's',
    light: '#0759eb',
    dark: '#0b7fec',
    d: 'M3 25.208 10 18.889V28.5A3.5 3.5 0 0 1 3 28.5Z',
  },
  {
    name: 'f',
    light: '#09358f',
    dark: '#1973e9',
    d: 'M3 20.25A5.25 5.25 0 0 1 8.25 15H15.736V17.917L10 18.889 3 25.208Z',
  },
  {
    name: 'r',
    light: '#008ae7',
    dark: '#78bdf2',
    d: 'M6.5 0H18A11 11 0 0 1 18 22H12.139C8.25 22 4.944 24.333 3 27.833V22.583C5.528 18.062 10.194 15 15.736 15H18A4 4 0 0 0 18 7H6.5A3.5 3.5 0 0 1 6.5 0Z',
  },
] as const;

/**
 * The dot of D-148 in the small mark's box: the colour of `danger` in the light theme, at the top right. The
 * mark is cut away round it, so it stands off the mark on any tab strip.
 */
const DOT = { x: 26, y: 6, clear: 7, fill: 5, colour: '#ef4444' } as const;

/** The only elements the brand file may contain: it ships on every page load, so it carries nothing active. */
const ALLOWED_ELEMENTS = new Set(['svg', 'defs', 'linearGradient', 'stop', 'g', 'path']);

export interface Mark {
  /** The gradients, as the brand file declares them, on one line. */
  readonly defs: string;
  /** The shapes, on one line. */
  readonly shapes: string;
}

const oneLine = (markup: string): string => markup.replace(/>\s+</g, '><').trim();

/** The gradients and shapes of the brand file; a file with anything else in it is refused, not cleaned. */
export const readMark = (svg: string): Mark => {
  const elements = new Set(
    [...svg.matchAll(/<\/?([A-Za-z][\w:-]*)/g)].map((match) => match[1] ?? ''),
  );
  for (const element of elements) {
    if (!ALLOWED_ELEMENTS.has(element)) {
      throw new Error(
        `the mark has a <${element}>: only ${[...ALLOWED_ELEMENTS].join(', ')} are drawn`,
      );
    }
  }
  if (/\s(?:on\w+|href|xlink:href|style)\s*=/i.test(svg) || /url\((?!#)/i.test(svg)) {
    throw new Error('the mark refers to something outside itself or carries a handler');
  }
  const defs = /<defs>[\s\S]*?<\/defs>/.exec(svg)?.[0];
  const shapes = /<g>([\s\S]*?)<\/g>/.exec(svg)?.[1];
  if (defs === undefined || shapes === undefined) {
    throw new Error('the mark is expected to have <defs> and one <g> of paths');
  }
  return { defs: oneLine(defs), shapes: oneLine(shapes) };
};

const smallMark = (): string => {
  const dark = SMALL_MARK.map(({ name, dark: fill }) => `.${name}{fill:${fill}}`).join('');
  return (
    `<style>@media (prefers-color-scheme:dark){${dark}}</style>` +
    // The light colours are attributes, not rules: a browser that refuses the style still draws the mark.
    SMALL_MARK.map(({ name, light, d }) => `<path class="${name}" fill="${light}" d="${d}"/>`).join(
      '',
    )
  );
};

/** `public/favicon.svg`: the small mark, on nothing. */
export const favicon = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${smallMark()}</svg>\n`;

/** `public/favicon-waiting.svg`: the favicon with the dot at its corner (D-148). */
export const waitingFavicon = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
  `<mask id="m"><path fill="#fff" d="M0 0H32V32H0Z"/>` +
  `<circle cx="${String(DOT.x)}" cy="${String(DOT.y)}" r="${String(DOT.clear)}" fill="#000"/></mask>` +
  `<g mask="url(#m)">${smallMark()}</g>` +
  `<circle cx="${String(DOT.x)}" cy="${String(DOT.y)}" r="${String(DOT.fill)}" fill="${DOT.colour}"/></svg>\n`;

/**
 * An installed application's picture: the mark on its ground. `rounded` for a launcher that draws no shape;
 * otherwise full-bleed, and the launcher or iOS cuts its own.
 */
export const installedIcon = (
  mark: Mark,
  { rounded, scale }: { readonly rounded: boolean; readonly scale: number },
): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">` +
  `<linearGradient id="ground" x2="0" y2="1"><stop stop-color="${GROUND.top}"/>` +
  `<stop offset="1" stop-color="${GROUND.bottom}"/></linearGradient>` +
  `<rect width="1024" height="1024"${rounded ? ` rx="${String(RADIUS)}"` : ''} fill="url(#ground)"/>` +
  mark.defs +
  `<g transform="translate(${String(512 + NUDGE)} 512) scale(${String(scale)}) translate(-512 -512)">${mark.shapes}</g>` +
  `</svg>\n`;
