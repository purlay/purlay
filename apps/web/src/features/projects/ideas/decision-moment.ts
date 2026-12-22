/**
 * The moment of a Yap (D-468): small pieces leave Save, gather into a tick on the idea's green, and the window the decision was
 * made in closes into it. It starts once the server has taken the decision, when the page has already changed (the idea's panel
 * gone with it from Awaiting, or the form folded away): what closes is a stand-in (`ui/moment.ts`), so nothing the person does
 * next waits for it. Its stages are shares of `duration-moment-decision` (`DECISION_SHARES`):
 *
 *   0       the pieces burst from Save and gather at the window's middle
 *   .19     the window closes into that point
 *   .43     the disc lands where the pieces met (spring); the tick draws itself on it
 *   .84     the tick fades
 */
import {
  centreOf,
  groundOf,
  movedBy,
  playMoment,
  shape,
  standInFor,
  type MomentStage,
  type Point,
} from '../../../ui/moment';
import { prefersReducedMotion } from '../../../ui/reduced-motion';

/** The stages, as shares of the moment. */
export const DECISION_SHARES = {
  burst: 0.21,
  gather: 0.28,
  closeAt: 0.19,
  close: 0.35,
  discAt: 0.43,
  disc: 0.28,
  tickAt: 0.5,
  tick: 0.34,
  /** The tick fading: the end of the moment. */
  leave: 0.16,
} as const;
/** How many pieces leave Save: enough to read as gathering, few enough to count as small. */
const PIECES = 10;
/** The fan they leave in, upwards from Save, and how far apart, in degrees. */
const FAN_CENTRE = -90;
const FAN_STEP = 20;
/** How far each flies out before it turns back, in CSS pixels: three rings, so they do not move as one. */
const BURST = [32, 46, 60] as const;
/** A piece's own box, in CSS pixels, and what is in it: a dot, or a short stroke along its flight, every other one. */
const PIECE_SIDE = 16;
const DOT_RADIUS = 3.5;
const STROKE_LENGTH = 11;
/** The tick's disc, in CSS pixels, and the tick on it, in the disc's box. */
const DISC_SIDE = 32;
const TICK = 'M9.5 16.5l4.3 4.3 8.7-9.1';
const TICK_WIDTH = 2.5;
/** How small the window gets as it closes into the point, and how small a piece is when it leaves and when it merges. */
const CLOSED_SCALE = 0.06;
const SMALL = 0.4;
/** How far a piece has faded as it merges. */
const MERGED = 0.6;
/** Where the disc starts as it lands. */
const LANDING_SCALE = 0.3;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

const drawPiece = (stage: MomentStage, from: Point, round: boolean): SVGSVGElement => {
  const sheet = stage.sheet(from, PIECE_SIDE, PIECE_SIDE);
  // Seen only as its flight says: once merged it has this look again, back where it left from.
  sheet.style.opacity = '0';
  const middle = PIECE_SIDE / 2;
  if (round) {
    shape(sheet, 'circle', { cx: middle, cy: middle, r: DOT_RADIUS }).style.fill =
      'var(--pill-green-dot)';
    return sheet;
  }
  shape(sheet, 'line', {
    x1: middle - STROKE_LENGTH / 2,
    y1: middle,
    x2: middle + STROKE_LENGTH / 2,
    y2: middle,
    'stroke-width': DOT_RADIUS,
    'stroke-linecap': 'round',
  }).style.stroke = 'var(--pill-green-dot)';
  return sheet;
};

const flyPieces = (stage: MomentStage, from: Point, to: Point): Animation[] => {
  const { burst, gather } = DECISION_SHARES;
  const home = { x: to.x - from.x, y: to.y - from.y };
  return Array.from({ length: PIECES }, (_, index) => {
    const angle = FAN_CENTRE + (index - (PIECES - 1) / 2) * FAN_STEP;
    const reach = BURST[index % BURST.length] ?? BURST[0];
    const out = {
      x: Math.cos(radians(angle)) * reach,
      y: Math.sin(radians(angle)) * reach,
    };
    const turn = `rotate(${String(angle)}deg)`;
    return drawPiece(stage, from, index % 2 === 0).animate(
      [
        // Out quickly and slowing (enter), then back in to the point (moment): each leg its own curve.
        {
          transform: `translate(0px, 0px) ${turn} scale(${String(SMALL)})`,
          opacity: 0,
          easing: stage.easing('--easing-enter'),
        },
        {
          transform: `${movedBy(out)} ${turn} scale(1)`,
          opacity: 1,
          offset: burst / (burst + gather),
          easing: stage.easing('--easing-moment'),
        },
        { transform: `${movedBy(home)} ${turn} scale(${String(SMALL)})`, opacity: MERGED },
      ],
      // Not kept once it has merged: the disc has landed over the point by then.
      { duration: (burst + gather) * stage.length, fill: 'backwards' },
    );
  });
};

const closeWindow = (stage: MomentStage, pane: HTMLElement, box: DOMRect, to: Point): Animation => {
  pane.style.transformOrigin = `${String(to.x - box.left)}px ${String(to.y - box.top)}px`;
  stage.layer.append(pane);
  return pane.animate(
    [
      { transform: 'scale(1)', opacity: 1 },
      { transform: `scale(${String(CLOSED_SCALE)})`, opacity: 0 },
    ],
    {
      duration: DECISION_SHARES.close * stage.length,
      delay: DECISION_SHARES.closeAt * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'both',
    },
  );
};

const drawTick = (stage: MomentStage, to: Point): Animation[] => {
  const { discAt, disc: landing, tickAt, tick: draw, leave } = DECISION_SHARES;
  // The disc and the tick on it, on a sheet each: the disc springs while the tick is still to come, and both leave as one.
  const mark = document.createElement('div');
  stage.layer.append(mark);
  const disc = stage.sheet(to, DISC_SIDE, DISC_SIDE, mark);
  const radius = DISC_SIDE / 2;
  shape(disc, 'circle', { cx: radius, cy: radius, r: radius }).style.fill = 'var(--pill-green-dot)';
  const tick = shape(stage.sheet(to, DISC_SIDE, DISC_SIDE, mark), 'path', {
    d: TICK,
    fill: 'none',
    'stroke-width': TICK_WIDTH,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    pathLength: 1,
    'stroke-dasharray': 1,
    'stroke-dashoffset': 1,
  });
  tick.style.stroke = 'var(--on-accent)';
  return [
    disc.animate(
      [
        { transform: `scale(${String(LANDING_SCALE)})`, opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      {
        duration: landing * stage.length,
        delay: discAt * stage.length,
        easing: stage.easing('--easing-spring'),
        fill: 'both',
      },
    ),
    tick.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: draw * stage.length,
      delay: tickAt * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'both',
    }),
    mark.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: leave * stage.length,
      delay: (1 - leave) * stage.length,
      easing: stage.easing('--easing-moment'),
      fill: 'forwards',
    }),
  ];
};

/** What holds the decision's form and goes with it when a decision takes the idea out of the list: its panel, or a dialog. */
const WINDOW = '[data-idea-panel], [role="dialog"]';

interface Witnessed {
  readonly element: HTMLElement;
  readonly box: DOMRect;
  readonly copy: HTMLElement;
}

const witness = (element: HTMLElement): Witnessed => {
  const box = element.getBoundingClientRect();
  const copy = standInFor(element, box);
  copy.style.backgroundColor = groundOf(element);
  // Taken to the compositor as it is drawn, not as it starts to close.
  copy.style.willChange = 'transform, opacity';
  return { element, box, copy };
};

/**
 * Takes what the moment needs while the form is still drawn (pressing Save): where Save is, and the boxes and stand-ins of the
 * form and of the window it is in. Answers what plays it once the decision is taken: the window closes into the tick where it
 * went with the decision (an idea decided out of Awaiting leaves the list, and its panel with it), the form alone where the
 * window stayed. Nothing is taken under reduced motion, where it plays nothing. It is called before the decision is sent, so
 * what it cannot take is reported and never thrown: decoration does not keep a decision from being made.
 */
export const witnessDecision = (form: HTMLElement, save: HTMLElement): (() => void) => {
  if (prefersReducedMotion()) return NOTHING_TO_PLAY;
  try {
    return playerOf(form, save);
  } catch (error) {
    reportError(error);
    return NOTHING_TO_PLAY;
  }
};

const NOTHING_TO_PLAY = (): void => undefined;

const playerOf = (form: HTMLElement, save: HTMLElement): (() => void) => {
  const from = centreOf(save.getBoundingClientRect());
  const pane = form.closest<HTMLElement>(WINDOW);
  const ownForm = witness(form);
  const ownPane = pane === null ? null : witness(pane);
  return () => {
    const closing = ownPane !== null && !ownPane.element.isConnected ? ownPane : ownForm;
    const to = centreOf(closing.box);
    playMoment(
      (stage) => [
        closeWindow(stage, closing.copy, closing.box, to),
        ...flyPieces(stage, from, to),
        ...drawTick(stage, to),
      ],
      { length: '--duration-moment-decision', anchored: true },
    );
  };
};
