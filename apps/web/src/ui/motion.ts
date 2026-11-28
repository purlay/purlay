/**
 * The movements of a card that changes — the setup wizard's (UX §11), the sign-in's and the password reset's
 * (UX §12, D-363): each is a class of `index.css`, played only when the person has not asked for less motion
 * (`ui/reduced-motion.ts`).
 */
/** The movements there are; each is a class of `index.css`. */
export type Movement = 'step-in' | 'step-back' | 'mark-settle' | 'nudge' | 'rise-in';

const CLASSES: Record<Movement, string> = {
  'step-in': 'animate-step-in',
  'step-back': 'animate-step-back',
  'mark-settle': 'animate-mark-settle',
  nudge: 'animate-nudge',
  'rise-in': 'animate-rise-in',
};

/** The class that plays `movement`, or nothing under reduced motion. */
export const movementClass = (movement: Movement, reduced: boolean): string =>
  reduced ? '' : CLASSES[movement];
