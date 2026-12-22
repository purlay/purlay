/**
 * What a person chose for the Board's cards: the fields a card shows and the colour along its edge, kept in this browser per
 * person, read back as chosen, and today's card wherever nothing usable is kept.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { installDom } from '../../../testing/dom';
import {
  DEFAULT_CARD_OPTIONS,
  accentHue,
  offeredAccents,
  shownAccent,
  cardOptionsKey,
  readCardOptions,
  useCardOptions,
  writeCardOptions,
} from './card-options';

installDom();

const ME = 'person-1';

afterEach(() => {
  localStorage.clear();
});

describe('a person’s card options', () => {
  test('nothing kept is today’s card: no colour', () => {
    expect(readCardOptions(null)).toEqual(DEFAULT_CARD_OPTIONS);
    expect(DEFAULT_CARD_OPTIONS.accent).toBe('none');
  });

  test('what is written is read back the same', () => {
    const chosen = { accent: 'priority' as const };
    expect(readCardOptions(writeCardOptions(chosen))).toEqual(chosen);
  });

  test('a kept value that is not JSON, of another version, or naming what this build does not know falls back field by field', () => {
    expect(readCardOptions('not json')).toEqual(DEFAULT_CARD_OPTIONS);
    expect(
      readCardOptions(JSON.stringify({ v: 2, hidden: ['assignee'], accent: 'status' })),
    ).toEqual(DEFAULT_CARD_OPTIONS);
    expect(readCardOptions(JSON.stringify({ v: 1, accent: 'rainbow' }))).toEqual({
      accent: 'none',
    });
    // A value kept before the fields moved to the view's Fields: its colour is read, its fields are the view's now.
    expect(
      readCardOptions(JSON.stringify({ v: 1, hidden: ['assignee', 'dates'], accent: 'status' })),
    ).toEqual({ accent: 'status' });
  });

  test('a choice is kept for this person on this device, and every reader of it changes at once', () => {
    const first = renderHook(() => useCardOptions(ME));
    const second = renderHook(() => useCardOptions(ME));
    act(() => {
      first.result.current[1]({ accent: 'status' });
    });
    expect(second.result.current[0]).toEqual({ accent: 'status' });
    expect(localStorage.getItem(cardOptionsKey(ME))).not.toBeNull();
    // Another person on the same browser keeps their own.
    const other = renderHook(() => useCardOptions('person-2'));
    expect(other.result.current[0]).toEqual(DEFAULT_CARD_OPTIONS);
  });

  test('the same choice read twice is the same object, so a reader is not drawn again for nothing', () => {
    localStorage.setItem(cardOptionsKey(ME), writeCardOptions({ accent: 'priority' }));
    const view = renderHook(() => useCardOptions(ME));
    const was = view.result.current[0];
    view.rerender();
    expect(view.result.current[0]).toBe(was);
  });

  test('a browser that refuses storage keeps the choice for the page', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      const view = renderHook(() => useCardOptions(ME));
      act(() => {
        view.result.current[1]({ accent: 'priority' });
      });
      expect(view.result.current[0].accent).toBe('priority');
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});

describe('the colour of a card’s edge', () => {
  test('by priority: only the pressing ones, urgent red and high amber; the rest draw no bar', () => {
    expect(accentHue('priority', 'urgent', 'blue')).toBe('red');
    expect(accentHue('priority', 'high', 'blue')).toBe('amber');
    expect(accentHue('priority', 'medium', 'blue')).toBeNull();
    expect(accentHue('priority', 'low', 'blue')).toBeNull();
    expect(accentHue('priority', 'none', 'blue')).toBeNull();
  });

  test('by status: its tone, but no grey bar for a neutral one; nothing at all by default', () => {
    expect(accentHue('status', 'none', 'violet')).toBe('violet');
    expect(accentHue('status', 'urgent', 'neutral')).toBeNull();
    expect(accentHue('none', 'urgent', 'red')).toBeNull();
  });
});

describe('a page drawn on the server', () => {
  test('draws today’s card, whatever this browser keeps', () => {
    localStorage.setItem(cardOptionsKey(ME), writeCardOptions({ accent: 'priority' }));
    const Shown = (): React.JSX.Element => <p>{useCardOptions(ME)[0].accent}</p>;
    expect(renderToString(<Shown />)).toContain('none');
  });
});

describe('where a status colour means something (owner, 2026-12-09)', () => {
  test('on columns of statuses Status is not offered, and a kept Status reads as none', () => {
    expect(offeredAccents('status')).toEqual(['none', 'priority']);
    expect(shownAccent('status', 'status')).toBe('none');
    expect(shownAccent('priority', 'status')).toBe('priority');
  });

  test('on columns of priorities Priority is not offered, and a kept Priority reads as none (#2209)', () => {
    expect(offeredAccents('priority')).toEqual(['none', 'status']);
    expect(shownAccent('priority', 'priority')).toBe('none');
    expect(shownAccent('status', 'priority')).toBe('status');
  });

  test('on columns of anything else every colour is offered and kept as chosen', () => {
    expect(offeredAccents('none')).toEqual(['none', 'status', 'priority']);
    expect(shownAccent('status', 'none')).toBe('status');
  });
});
