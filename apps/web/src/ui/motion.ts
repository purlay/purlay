/**
 * The movements of a card that changes — the setup wizard's (UX §11), the sign-in's and the password reset's
 * (UX §12, D-363) — and of the work views (UX §9, D-366): a panel that slides in beside a list and out again, a thing that
 * settles where it was dropped, and a change the server refused moving back. Each is a class of `index.css` on `transform`
 * and `opacity` alone, played only when the person has not asked for less motion (`ui/reduced-motion.ts`). A row or a card
 * that changes place moves by FLIP instead (`ui/flip.ts`).
 */
/** The movements there are; each is a class of `index.css`. */
export type Movement =
  | 'step-in'
  | 'step-back'
  | 'mark-settle'
  | 'nudge'
  | 'rise-in'
  | 'panel-in'
  | 'panel-out'
  | 'settle'
  | 'move-back'
  | 'card-settle'
  | 'card-reject';

const CLASSES: Record<Movement, string> = {
  'step-in': 'animate-step-in',
  'step-back': 'animate-step-back',
  'mark-settle': 'animate-mark-settle',
  nudge: 'animate-nudge',
  'rise-in': 'animate-rise-in',
  'panel-in': 'animate-panel-in',
  'panel-out': 'animate-panel-out',
  settle: 'animate-settle',
  'move-back': 'animate-move-back',
  // The board's card (approved Projects design): it settles lifted, and a refused move slides back from 16px.
  'card-settle': 'animate-card-settle',
  'card-reject': 'animate-card-reject',
};

/** The class that plays `movement`, or nothing under reduced motion. */
export const movementClass = (movement: Movement, reduced: boolean): string =>
  reduced ? '' : CLASSES[movement];
