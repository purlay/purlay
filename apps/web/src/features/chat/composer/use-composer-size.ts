/** Fit wrapped lines as well as explicit newlines, without letting a draft consume the feed. */
import { useCallback, useLayoutEffect, type RefObject } from 'react';
import { composerBounds } from './composer-text';

/**
 * The height range of a field, in pixels, for a line height, the viewport it sits in and the field's own padding and
 * border (`around`). Declared outside a component, or every render measures again.
 */
export type FieldBounds = (
  line: number,
  viewport: number,
  around: number,
) => { readonly minimum: number; readonly maximum: number };

/** The composer's field and a message being edited (#3033): as high as their words, within `bounds`. */
export const useComposerSize = (
  field: RefObject<HTMLTextAreaElement | null>,
  text: string,
  sourceMode: boolean,
  bounds: FieldBounds = composerBounds,
): void => {
  const fit = useCallback((): void => {
    const box = field.current;
    if (box === null) return;
    const style = getComputedStyle(box);
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
    if (!Number.isFinite(line)) return;
    const viewport = window.visualViewport?.height ?? window.innerHeight;
    const px = (value: string): number => parseFloat(value) || 0;
    const border = px(style.borderTopWidth) + px(style.borderBottomWidth);
    const padding = px(style.paddingTop) + px(style.paddingBottom);
    const { minimum, maximum } = bounds(line, viewport, padding + border);
    if (box.hidden) return;
    const previousScroll = box.scrollTop;
    const atBottom = previousScroll + box.clientHeight >= box.scrollHeight - 1;
    box.style.height = 'auto';
    // `scrollHeight` counts the padding and not the border.
    const words = box.scrollHeight + border;
    box.style.height = `${String(Math.min(maximum, Math.max(minimum, words)))}px`;
    box.scrollTop = atBottom ? box.scrollHeight - box.clientHeight : previousScroll;
  }, [field, bounds]);

  useLayoutEffect(fit, [fit, text, sourceMode]);
  useLayoutEffect(() => {
    const box = field.current;
    if (box === null) return;
    let width = box.getBoundingClientRect().width;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((): void => {
            const next = box.getBoundingClientRect().width;
            if (next === width) return;
            width = next;
            fit();
          });
    observer?.observe(box);
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return (): void => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
    };
  }, [field, fit]);
};
