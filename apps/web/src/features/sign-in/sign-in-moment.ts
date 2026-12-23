/**
 * The moment of signing in (D-468): the button pressed gathers itself into a point, the three parts of Purlay's mark fly in and
 * join there, and the page signed in to opens behind them. It starts as the server has said yes and the page goes on in the same
 * moment: a copy of the card fades on a ground of the sign-in page's own colours, which clears once the mark has joined, so the
 * workspace is drawn and reading under it the whole time. A press or a key clears it at once (`ui/moment.ts`).
 *
 * The parts are the mark's own paths, read from the files the page draws (`public/purlay-mark.svg`, and `purlay-mark-dark.svg`
 * where the theme is dark, D-485), their gradients renamed so they cannot meet another drawing's. Its stages are shares of `duration-moment-sign-in`
 * (`SIGN_IN_SHARES`), every move eased at both ends:
 *
 *   0       the card fades on the ground; the button narrows to its height, its words gone first
 *   .12     a disc of its fill takes its place and shrinks to a point, which fades under the parts
 *   .16     the stem, the fold and the ribbon fly in, each starting while the one before is still on its way
 *   .70     joined; the mark rests
 *   .76     the mark grows a little and fades as the ground clears onto the page, the two as one
 */
import lightMark from '../../../public/purlay-mark.svg?raw';
import darkMark from '../../../public/purlay-mark-dark.svg?raw';
import {
  centreOf,
  movedBy,
  playMoment,
  shape,
  standInFor,
  type MomentStage,
} from '../../ui/moment';

/** The mark's side on the layer, in CSS pixels (its drawing fills about two thirds of it): the button's height, a little over. */
const MARK_SIDE = 96;
/** The side of the box the mark is drawn in (`purlay-mark.svg`'s view box). */
const MARK_BOX = 1024;
/**
 * Where each part comes from, in the mark's own units (about 100 CSS pixels away at its side), and turned how far: the stem from
 * below, the fold from the left, the ribbon from above, so they meet rather than stack.
 */
const PARTS = [
  { x: -900, y: 1100, turn: -24 },
  { x: -1200, y: -300, turn: 12 },
  { x: 1000, y: -1000, turn: 18 },
] as const;
/** How many of the mark's paths draw each part, back to front: the ribbon's end is a path of its own and flies with it. */
const PATHS_OF_PARTS = [1, 1, 2] as const;
/** The stages, as shares of the moment: long enough for the joining to be read. */
export const SIGN_IN_SHARES = {
  /** The card's fade, and the button's words'. */
  card: 0.18,
  /** The button narrowing to its height. */
  gather: 0.22,
  /** The disc shrinking to a point, then the point fading. */
  shrink: 0.16,
  pointFade: 0.2,
  /** When the first part sets out, how far apart they do, and how long each flies. */
  partsStart: 0.16,
  partsApart: 0.06,
  flight: 0.42,
  /** The mark leaving as the page shows: the end of the moment; before it, joined, it rests. */
  leave: 0.24,
} as const;
/**
 * Where, in the button's narrowing, the disc of its fill comes over it and where its copy has gone under the disc: late, once it
 * is nearly as narrow as the disc, so no corner of it shows past the disc.
 */
const DISC_SHOWS = [0.35, 0.6] as const;
const COPY_FADES = [0.45, 0.75] as const;
/** How small the disc gets before the parts arrive at it: a point, still seen. */
const POINT_SCALE = 0.22;
/** How far into its flight, eased, a part is fully drawn: early, so the joining is seen rather than faded into. */
const PART_DRAWN = 0.45;
/** How much the joined mark grows as it fades. */
const LEAVING_SCALE = 1.12;

interface MarkParts {
  readonly defs: Element;
  /** A group for each of `PARTS`, holding its paths. */
  readonly groups: readonly Element[];
}

/** The mark's parts and gradients, by the file they are from, read once and copied for each moment. */
const markParts = new Map<string, MarkParts>();

const partsOfMark = (): MarkParts => {
  const source = document.documentElement.dataset['theme'] === 'light' ? lightMark : darkMark;
  const read = markParts.get(source);
  if (read !== undefined) return read;
  const mark = new DOMParser().parseFromString(source, 'image/svg+xml');
  const defs = mark.querySelector('defs');
  const paths = [...mark.querySelectorAll('g > path')];
  if (defs === null || paths.length !== PATHS_OF_PARTS.reduce((sum, count) => sum + count, 0))
    throw new Error('purlay-mark.svg is drawn in three parts with their gradients');
  // Renamed, so the layer's gradients are never another drawing's of the same name.
  for (const gradient of defs.querySelectorAll('[id]')) gradient.id = `moment-${gradient.id}`;
  for (const path of paths) {
    const fill = path.getAttribute('fill') ?? '';
    path.setAttribute('fill', fill.replace('url(#', 'url(#moment-'));
  }
  let next = 0;
  const groups = PATHS_OF_PARTS.map((count) => {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.append(...paths.slice(next, next + count));
    next += count;
    return group;
  });
  const parts = { defs, groups };
  markParts.set(source, parts);
  return parts;
};

const fadeGround = (stage: MomentStage, ground: Element): Animation => {
  const veil = document.createElement('div');
  const look = getComputedStyle(ground);
  Object.assign(veil.style, {
    position: 'absolute',
    inset: '0',
    backgroundColor: look.backgroundColor,
    backgroundImage: look.backgroundImage,
  });
  stage.layer.append(veil);
  return veil.animate(
    [
      { opacity: 1 },
      { opacity: 1, offset: 1 - SIGN_IN_SHARES.leave, easing: stage.easing('--easing-moment') },
      { opacity: 0 },
    ],
    { duration: stage.length, fill: 'both' },
  );
};

/** The card, as it was, fading on the ground: the page under it has already gone on. Its button is the moment's own copy. */
const fadeCard = (stage: MomentStage, copy: HTMLElement): Animation => {
  stage.layer.append(copy);
  return copy.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: SIGN_IN_SHARES.card * stage.length,
    easing: stage.easing('--easing-moment'),
    fill: 'forwards',
  });
};

const gatherButton = (stage: MomentStage, copy: HTMLElement, box: DOMRect): Animation[] => {
  // Its words in one element of their own, whatever the button holds, so they fade before they are squeezed.
  const words = document.createElement('span');
  words.append(...copy.childNodes);
  copy.append(words);
  stage.layer.append(copy);
  return [
    copy.animate(
      [
        { transform: 'scaleX(1)', opacity: 1, easing: stage.easing('--easing-moment') },
        { opacity: 1, offset: COPY_FADES[0] },
        { opacity: 0, offset: COPY_FADES[1] },
        { transform: `scaleX(${String(box.height / box.width)})`, opacity: 0 },
      ],
      { duration: SIGN_IN_SHARES.gather * stage.length, fill: 'forwards' },
    ),
    words.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: SIGN_IN_SHARES.card * stage.length,
      fill: 'forwards',
    }),
  ];
};

const shrinkToPoint = (stage: MomentStage, fill: string, box: DOMRect): Animation => {
  const { gather, shrink, pointFade } = SIGN_IN_SHARES;
  const whole = gather + shrink + pointFade;
  const sheet = stage.sheet(centreOf(box), box.height, box.height);
  const radius = box.height / 2;
  shape(sheet, 'circle', { cx: radius, cy: radius, r: radius }).style.fill = fill;
  return sheet.animate(
    [
      { transform: 'scale(1)', opacity: 0 },
      { transform: 'scale(1)', opacity: 0, offset: (DISC_SHOWS[0] * gather) / whole },
      { transform: 'scale(1)', opacity: 1, offset: (DISC_SHOWS[1] * gather) / whole },
      {
        transform: 'scale(1)',
        opacity: 1,
        offset: gather / whole,
        easing: stage.easing('--easing-moment'),
      },
      {
        transform: `scale(${String(POINT_SCALE)})`,
        opacity: 1,
        offset: (gather + shrink) / whole,
      },
      { transform: `scale(${String(POINT_SCALE)})`, opacity: 0 },
    ],
    { duration: whole * stage.length, fill: 'forwards' },
  );
};

const joinMark = (stage: MomentStage, box: DOMRect): Animation[] => {
  const { defs, groups } = partsOfMark();
  const middle = centreOf(box);
  const mark = document.createElement('div');
  Object.assign(mark.style, {
    position: 'absolute',
    inset: '0',
    transformOrigin: `${String(middle.x)}px ${String(middle.y)}px`,
  });
  stage.layer.append(mark);
  const { partsStart, partsApart, flight, leave } = SIGN_IN_SHARES;
  const scale = MARK_SIDE / MARK_BOX;
  const flights = PARTS.map((from, index) => {
    const part = groups[index]?.cloneNode(true);
    if (!(part instanceof SVGGElement)) throw new Error('the mark is drawn in groups of paths');
    const sheet = stage.sheet(middle, MARK_SIDE, MARK_BOX, mark);
    // The gradients once: every part's fill finds them by name.
    if (index === 0) sheet.append(defs.cloneNode(true));
    sheet.append(part);
    // Each turns about its own middle, not the mark's.
    const drawn = centreOf(part.getBBox());
    sheet.style.transformOrigin = `${String(drawn.x * scale)}px ${String(drawn.y * scale)}px`;
    return sheet.animate(
      [
        {
          transform: `${movedBy({ x: from.x * scale, y: from.y * scale })} rotate(${String(from.turn)}deg)`,
          opacity: 0,
        },
        { opacity: 1, offset: PART_DRAWN },
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
      ],
      {
        duration: flight * stage.length,
        delay: (partsStart + index * partsApart) * stage.length,
        easing: stage.easing('--easing-moment'),
        fill: 'both',
      },
    );
  });
  const leaving = mark.animate(
    [
      { transform: 'scale(1)', opacity: 1 },
      { transform: `scale(${String(LEAVING_SCALE)})`, opacity: 0 },
    ],
    {
      duration: leave * stage.length,
      delay: (1 - leave) * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'forwards',
    },
  );
  return [...flights, leaving];
};

/**
 * Plays the moment from `button`, the one the person signed in with, on `card`, as the page goes on. Called before the page
 * changes: their boxes and looks are taken now, and the button is hidden while its stand-in moves, so the two are never seen
 * together.
 */
export const playSignInMoment = (button: HTMLElement, card: HTMLElement): void => {
  const box = button.getBoundingClientRect();
  const fill = getComputedStyle(button).backgroundColor;
  playMoment(
    (stage) => {
      const buttonCopy = standInFor(button, box);
      // Hidden before the card is copied: the card's copy has no button of its own to show twice.
      button.style.opacity = '0';
      const cardCopy = standInFor(card, card.getBoundingClientRect());
      return [
        fadeGround(stage, card.closest('main') ?? document.body),
        fadeCard(stage, cardCopy),
        ...gatherButton(stage, buttonCopy, box),
        shrinkToPoint(stage, fill, box),
        ...joinMark(stage, box),
      ];
    },
    {
      length: '--duration-moment-sign-in',
      anchored: false,
      restore: () => {
        button.style.removeProperty('opacity');
      },
    },
  );
};
