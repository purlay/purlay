/**
 * The frame's two live regions, for what a change says when no focus moves to it: `polite` for what is going on (a request
 * under way, a wait), `assertive` for a refusal. Both are in the page from its first paint and only ever written to, since a
 * region that arrives together with its words is read by some screen readers and not by others. They stand in the frame, not
 * on a card, so what a card says as it leaves is still said.
 *
 * A sentence is cleared and then set on the next frame, so the same one twice is read twice. What a field's own description
 * already says is not said here as well.
 */
import { VisuallyHidden } from './visually-hidden';

type Tone = 'polite' | 'assertive';

const regions: Record<Tone, HTMLElement | null> = { polite: null, assertive: null };

/** Says `words` once; an empty string only clears what was said before. */
export const announce = (tone: Tone, words: string): void => {
  const region = regions[tone];
  if (region === null) return;
  region.textContent = '';
  if (words === '') return;
  requestAnimationFrame(() => {
    region.textContent = words;
  });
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
