/**
 * The views' motion reads its lengths off the stylesheet's tokens, which the build may spell `.2s` rather than `200ms`: a bare
 * `parseFloat` took that for 0.2 ms and played nothing (found by the P0.1 verification of 2026-12-05).
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { useViewMotion } from './view-motion';

installDom();

describe('the views’ motion lengths', () => {
  const played: KeyframeAnimationOptions[] = [];
  let original: unknown;

  beforeEach(() => {
    original = Reflect.get(HTMLElement.prototype, 'animate');
    played.length = 0;
    Reflect.set(
      HTMLElement.prototype,
      'animate',
      (_keyframes: unknown, options?: number | KeyframeAnimationOptions): unknown => {
        if (typeof options === 'object') played.push(options);
        return { addEventListener: () => undefined, cancel: () => undefined };
      },
    );
    document.documentElement.style.setProperty('--duration-view-out', '.09s');
  });

  afterEach(() => {
    Reflect.set(HTMLElement.prototype, 'animate', original);
    document.documentElement.style.removeProperty('--duration-view-out');
  });

  test('a token the build spells in seconds plays for its milliseconds, not a thousandth of them', () => {
    const { result } = renderHook(() => useViewMotion());
    result.current.content.current = document.createElement('div');
    result.current.layer.current = document.createElement('div');
    document.body.append(result.current.content.current);
    result.current.leave('list', 'board', ['list', 'board']);
    expect(played.at(-1)?.duration).toBe(90);
  });
});
