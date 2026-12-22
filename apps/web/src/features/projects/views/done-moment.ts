/**
 * The moment of work done (D-468): the status's glyph turns from a line into a tick, and the row or the card it is on takes the
 * done pill's green while it does and gives it back. The change is drawn at once and the moment plays over it, in the row, the
 * card or the pill itself, so it goes where they go: a card gliding to its column and a row to its group carry it with them. Its
 * stages are shares of `duration-moment-done` (`DONE_SHARES`), short, since it is made often:
 *
 *   0       the ring the glyph was drawn as closes round
 *   .24     the disc fills it from its middle (spring); the green comes up with it
 *   .41     the tick draws itself on the disc
 *   1       the green has gone
 *
 * A Board card draws no status, so on one the tick comes over the glyph beside its key, and gives it back at the end.
 */
import { playMoment, shape, type MomentStage } from '../../../ui/moment';
import { doneFace } from '../../../ui/status-glyph';

/** The stages, as shares of the moment; the green lasts it all. */
export const DONE_SHARES = {
  ring: 0.34,
  discAt: 0.24,
  disc: 0.34,
  tickAt: 0.41,
  tick: 0.41,
  /** A card's tick going, its own glyph back under it: the end of the moment. */
  leave: 0.18,
} as const;
/** The ring's line at the start: the open part a dashed or part-filled glyph shows, closing as it goes. */
const OPEN_RING = 0.75;
/** Where the disc starts as it fills. */
const FILL_FROM = 0.2;
/** The share of the moment the green takes to come up. */
const TINT_PEAK = 0.35;
/** The box the tick on a card is drawn in: `StatusGlyph`'s smallest. */
const CARD_FACE = 12;

/** Where the moment plays, found by these marks: a status pill (its value the shape it draws), a row or a card, a card's glyph. */
export const STATUS_PILL = '[data-status-pill]';
const TINTED = '[data-row-box], [data-board-card]';
const CARD_GLYPH = '[data-card-glyph]';
const ROW_GROUND = '[data-row-ground]';

/** Takes what puts a place back as it was: told before anything moves there, so a moment that fails midway leaves no mark. */
type PutBack = (restore: () => void) => void;

const fillDisc = (stage: MomentStage, disc: SVGElement): Animation =>
  disc.animate(
    [
      { transform: `scale(${String(FILL_FROM)})`, opacity: 0 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    {
      duration: DONE_SHARES.disc * stage.length,
      delay: DONE_SHARES.discAt * stage.length,
      easing: stage.easing('--easing-spring'),
      fill: 'both',
    },
  );

/** The tick's line is measured as 1 (`pathLength`), so its dash is the whole of it whatever the box. */
const drawTick = (stage: MomentStage, tick: SVGElement): Animation =>
  tick.animate(
    [
      { strokeDasharray: '1', strokeDashoffset: '1' },
      { strokeDasharray: '1', strokeDashoffset: '0' },
    ],
    {
      duration: DONE_SHARES.tick * stage.length,
      delay: DONE_SHARES.tickAt * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'both',
    },
  );

/** The done glyph of a status pill draws itself: its own disc and tick, and a ring that closes round before they come. */
const drawOnPill = (
  stage: MomentStage,
  glyph: SVGSVGElement,
  putBack: PutBack,
): readonly Animation[] => {
  const disc = glyph.querySelector('circle');
  const tick = glyph.querySelector('path');
  if (disc === null || tick === null) return [];
  const { centre, ring: radius } = doneFace(2 * Number(disc.getAttribute('cx')));
  const ring = shape(glyph, 'circle', {
    cx: centre,
    cy: centre,
    r: radius,
    fill: 'none',
    stroke: 'currentColor',
    class: 'icon-stroke',
    pathLength: 1,
    'stroke-dasharray': 1,
  });
  disc.setAttribute('data-moment', 'disc');
  tick.setAttribute('pathLength', '1');
  putBack(() => {
    ring.remove();
    // They hold their last frame on the page's own glyph, and a moment that failed midway answered none to be ended by.
    for (const part of [disc, tick])
      for (const animation of part.getAnimations()) animation.cancel();
    disc.removeAttribute('data-moment');
    tick.removeAttribute('pathLength');
  });
  return [
    ring.animate([{ strokeDashoffset: OPEN_RING }, { strokeDashoffset: 0 }], {
      duration: DONE_SHARES.ring * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'forwards',
    }),
    fillDisc(stage, disc),
    drawTick(stage, tick),
  ];
};

/** The same tick over the glyph beside a card's key, which is back under it as it goes. */
const drawOnCard = (
  stage: MomentStage,
  holder: HTMLElement,
  putBack: PutBack,
): readonly Animation[] => {
  const { centre, disc: radius, tick: line } = doneFace(CARD_FACE);
  const face = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  face.setAttribute('viewBox', `0 0 ${String(CARD_FACE)} ${String(CARD_FACE)}`);
  face.setAttribute('aria-hidden', 'true');
  face.setAttribute('data-moment', 'card-tick');
  const disc = shape(face, 'circle', {
    cx: centre,
    cy: centre,
    r: radius,
    fill: 'currentColor',
    'data-moment': 'disc',
  });
  const tick = shape(face, 'path', {
    d: line,
    fill: 'none',
    class: 'icon-stroke stroke-table-surface',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    pathLength: 1,
  });
  holder.append(face);
  putBack(() => {
    face.remove();
  });
  return [
    fillDisc(stage, disc),
    drawTick(stage, tick),
    face.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: DONE_SHARES.leave * stage.length,
      delay: (1 - DONE_SHARES.leave) * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'forwards',
    }),
  ];
};

/** The row's or the card's green, on a layer under its words (`index.css`). */
const tint = (stage: MomentStage, surface: HTMLElement, putBack: PutBack): readonly Animation[] => {
  surface.dataset['moment'] = 'done';
  putBack(() => {
    delete surface.dataset['moment'];
  });
  const comeAndGo = (element: Element, pseudoElement: '::after' | '::before'): Animation =>
    element.animate(
      [
        { opacity: 0, easing: stage.easing('--easing-enter') },
        { opacity: 1, offset: TINT_PEAK, easing: stage.easing('--easing-moment') },
        { opacity: 0 },
      ],
      { duration: stage.length, pseudoElement },
    );
  return [
    comeAndGo(surface, '::after'),
    // Parts of a row that paint its fill again over that layer, which would stand on the green as white boxes.
    ...[...surface.querySelectorAll(ROW_GROUND)].map((part) => comeAndGo(part, '::before')),
  ];
};

/**
 * Plays the moment on `place`, just drawn done: a List row or a Board card, or the panel's status pill alone. Answers what ends
 * it.
 */
export const playDoneMoment = (place: HTMLElement): (() => void) => {
  const surface = place.closest<HTMLElement>(TINTED);
  const pill = place.matches(STATUS_PILL) ? place : place.querySelector<HTMLElement>(STATUS_PILL);
  const glyph = pill?.querySelector('svg') ?? null;
  const holder = place.querySelector<HTMLElement>(CARD_GLYPH);
  const restores: (() => void)[] = [];
  const putBack: PutBack = (restore) => {
    restores.push(restore);
  };
  return playMoment(
    (stage) => [
      ...(glyph === null ? [] : drawOnPill(stage, glyph, putBack)),
      ...(holder === null ? [] : drawOnCard(stage, holder, putBack)),
      ...(surface === null ? [] : tint(stage, surface, putBack)),
    ],
    {
      length: '--duration-moment-done',
      // Drawn in the row, the card or the pill, which a scroll takes with it.
      anchored: false,
      restore: () => {
        for (const restore of restores) restore();
      },
    },
  );
};
