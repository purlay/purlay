/**
 * The frame's two live regions, for what a change says when no focus moves to it: `polite` for what is going on (a request
 * under way, a wait), `assertive` for a refusal. Both are in the page from its first paint and only ever written to, since a
 * region that arrives together with its words is read by some screen readers and not by others. They stand in the frame, not
 * on a card, so what a card says as it leaves is still said.
 *
 * A sentence is cleared and then set on the next frame, so the same one twice is read twice; a later one in the same frame
 * replaces it. What a field's own description already says is not said here as well.
 */
import { forgetWithPerson, useReadOutWhileHere } from '../lib/page-person';
import { VisuallyHidden } from './visually-hidden';

type Tone = 'polite' | 'assertive';

const regions: Record<Tone, HTMLElement | null> = { polite: null, assertive: null };
/** How many times each region was written to, so that a sentence said again is not taken for the one before it. */
const turns: Record<Tone, number> = { polite: 0, assertive: 0 };
const pending: Record<Tone, number | null> = { polite: null, assertive: null };

/** Says `words` once; an empty string only clears what was said before, and what was about to be. */
export const announce = (tone: Tone, words: string): void => {
  const region = regions[tone];
  if (region === null) return;
  const waiting = pending[tone];
  if (waiting !== null) cancelAnimationFrame(waiting);
  pending[tone] = null;
  region.textContent = '';
  turns[tone] += 1;
  if (words === '') return;
  pending[tone] = requestAnimationFrame(() => {
    pending[tone] = null;
    region.textContent = words;
  });
};

// What was read out to one person is not there for the next one to find.
forgetWithPerson(() => {
  announce('polite', '');
  announce('assertive', '');
});

/** `announce` for a signed-in person's screens: an answer that comes after they have left is not read out to the next one. */
export const useAnnounce = (): typeof announce => useReadOutWhileHere(announce);

/**
 * `announce` for a sentence that does not stay: answers what takes it out of the region once it is heard. That does nothing once
 * anything has been said since, the same words too: they are somebody's to hear anew (#2722).
 */
export const announceForNow = (tone: Tone, words: string): (() => void) => {
  announce(tone, words);
  const mine = turns[tone];
  return () => {
    if (turns[tone] === mine) announce(tone, '');
  };
};

const Region = ({ tone }: { readonly tone: Tone }): React.JSX.Element => (
  <VisuallyHidden>
    <div
      data-announcer=""
      aria-live={tone}
      aria-atomic="true"
      ref={(element) => {
        regions[tone] = element;
      }}
    />
  </VisuallyHidden>
);

export const Announcer = (): React.JSX.Element => (
  <>
    <Region tone="polite" />
    <Region tone="assertive" />
  </>
);
