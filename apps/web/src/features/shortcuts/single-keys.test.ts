/**
 * The one gate every module's single keys ask (D-453): a letter or a digit runs only while single keys are on, and
 * everything else — a modifier's chord, an arrow, Enter, Escape — is never the gate's to refuse.
 */
import { describe, expect, test } from 'bun:test';
import {
  isSingleKey,
  isSingleKeySequence,
  parseSingleKeys,
  serialiseSingleKeys,
  singleKeyAllowed,
  singleKeysKey,
} from './single-keys';

describe('which keys are single keys', () => {
  test('a letter, in either case and in Turkish, and a digit', () => {
    for (const key of ['c', 'C', 'i', 'ı', 'İ', 'j', 'y', 'ş', '1', '9', '0'])
      expect(isSingleKey(key)).toBe(true);
  });

  test('not an arrow, Enter, Escape, Space, a symbol or a named key', () => {
    for (const key of [
      'ArrowUp',
      '→',
      'Enter',
      'Escape',
      ' ',
      '/',
      '+',
      '-',
      '=',
      'F2',
      'Home',
      '',
    ])
      expect(isSingleKey(key)).toBe(false);
  });
});

describe('the gate', () => {
  test('on, every key may run', () => {
    for (const key of ['c', '1', 'Enter', 'ArrowDown'])
      expect(singleKeyAllowed(key, true)).toBe(true);
  });

  test('off, a letter or a digit does nothing and every other key runs as before', () => {
    for (const key of ['c', 'C', 'İ', '5', 'y']) expect(singleKeyAllowed(key, false)).toBe(false);
    for (const key of ['Enter', 'Escape', 'ArrowRight', 'Home', 'End', ' ', 'F2'])
      expect(singleKeyAllowed(key, false)).toBe(true);
  });
});

describe('the reference', () => {
  test('a sequence of one letter, one digit, or a run of digits is a single key', () => {
    for (const sequence of [['C'], ['1…9'], ['J'], ['M']])
      expect(isSingleKeySequence(sequence)).toBe(true);
  });

  test('a chord, an arrow and a named key are not', () => {
    for (const sequence of [
      ['⌘', 'K'],
      ['Ctrl', '/'],
      ['→'],
      ['Enter'],
      ['Esc'],
      ['F2'],
      ['Space'],
      ['Alt', '↑'],
    ])
      expect(isSingleKeySequence(sequence)).toBe(false);
  });
});

describe('where it is kept', () => {
  test('per person, under a key that signing out does not forget', () => {
    expect(singleKeysKey('user-1')).toBe('purlay.keys.single.user-1');
    expect(singleKeysKey('user-1').startsWith('purlay.person')).toBe(false);
  });

  test('nothing kept, or what cannot be read, is on', () => {
    for (const text of [null, '', 'on', 'true', 'false', 'OFF', '0', '{}', 'null'])
      expect(parseSingleKeys(text)).toBe(true);
  });

  test('off survives a reload, and on again too', () => {
    expect(parseSingleKeys(serialiseSingleKeys(false))).toBe(false);
    expect(parseSingleKeys(serialiseSingleKeys(true))).toBe(true);
  });
});
