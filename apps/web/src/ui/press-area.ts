/**
 * A press area a finger's height (44 px) laid over a control drawn smaller (#3033): nothing drawn moves, and a mouse is
 * given nothing. Each is raised over what follows it on the page, which would otherwise take what reaches below.
 */

/** Round the control's middle, as wide as it is. */
export const PRESS_AREA =
  'coarse:relative coarse:after:absolute coarse:after:z-raised coarse:after:h-touch coarse:after:inset-x-0 coarse:after:top-1/2 coarse:after:-translate-y-1/2';

/** A finger's square round the control's middle, for a glyph narrower than a finger (#2663). */
export const PRESS_AREA_SQUARE =
  'coarse:relative coarse:after:absolute coarse:after:z-raised coarse:after:size-touch coarse:after:left-1/2 coarse:after:top-1/2 coarse:after:-translate-1/2';

/**
 * In a card's head, which clips what reaches above it: from just over the control, downwards. `SQUARE` is for a glyph
 * narrower than a finger.
 */
export const PRESS_AREA_IN_HEAD =
  'coarse:relative coarse:after:absolute coarse:after:z-raised coarse:after:h-touch coarse:after:inset-x-0 coarse:after:-top-1';
export const PRESS_AREA_IN_HEAD_SQUARE =
  'coarse:relative coarse:after:absolute coarse:after:z-raised coarse:after:size-touch coarse:after:left-1/2 coarse:after:-top-1 coarse:after:-translate-x-1/2';
