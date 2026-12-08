/**
 * A segmented control's sliding key (owner, after v0.10.0): it sits under the chosen segment, slides there from where it is
 * drawn when the choice changes, and is put in place without a slide under reduced motion.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { SegmentTrack } from './segment-track';

installDom();

/** Two segments, 40 and 64 wide, side by side from 2: what a browser would measure. */
const Track = ({ chosen }: { readonly chosen: 'a' | 'b' }): React.JSX.Element => (
  <SegmentTrack chosen={chosen} aria-label="Views" role="group">
    {(['a', 'b'] as const).map((each) => (
      <button
        key={each}
        type="button"
        aria-pressed={chosen === each}
        ref={(element) => {
          if (element === null) return;
          Object.defineProperty(element, 'offsetLeft', {
            configurable: true,
            value: each === 'a' ? 2 : 42,
          });
          Object.defineProperty(element, 'offsetWidth', {
            configurable: true,
            value: each === 'a' ? 40 : 64,
          });
        }}
      >
        {each}
      </button>
    ))}
  </SegmentTrack>
);

const keyOf = (container: HTMLElement): HTMLElement => {
  const key = container.querySelector<HTMLElement>('[aria-hidden="true"]');
  if (key === null) throw new Error('no key');
  return key;
};

describe('a segment track', () => {
  test('its key sits under the chosen segment and slides to the next one chosen', () => {
    const animate = spyOn(HTMLElement.prototype, 'animate');
    try {
      const { container, rerender } = render(<Track chosen="a" />);
      const key = keyOf(container);
      expect(key.style.transform).toBe('translateX(2px)');
      expect(key.style.width).toBe('40px');
      expect(animate).toHaveBeenCalledTimes(0);
      rerender(<Track chosen="b" />);
      expect(key.style.transform).toBe('translateX(42px)');
      expect(key.style.width).toBe('64px');
      expect(animate).toHaveBeenCalledTimes(1);
      const frames = animate.mock.calls[0]?.[0];
      expect(Array.isArray(frames) ? frames.at(-1)?.['transform'] : undefined).toBe(
        'translateX(42px) scaleX(1)',
      );
    } finally {
      animate.mockRestore();
    }
  });

  test('under reduced motion the key is put in place, not slid', () => {
    const realMatch = window.matchMedia.bind(window);
    window.matchMedia = (query: string): MediaQueryList =>
      query.includes('prefers-reduced-motion')
        ? ({ matches: true, media: query } as MediaQueryList)
        : realMatch(query);
    const animate = spyOn(HTMLElement.prototype, 'animate');
    try {
      const { container, rerender } = render(<Track chosen="a" />);
      rerender(<Track chosen="b" />);
      expect(keyOf(container).style.transform).toBe('translateX(42px)');
      expect(animate).toHaveBeenCalledTimes(0);
    } finally {
      animate.mockRestore();
      window.matchMedia = realMatch;
    }
  });
});
