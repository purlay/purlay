import { describe, expect, test } from 'bun:test';
import { referenceTrigger } from './reference-trigger';

const at = (before: string, after = '', atStart = true): ReturnType<typeof referenceTrigger> =>
  referenceTrigger({ before, after, atMessageStart: atStart });

describe('what opens the item picker', () => {
  test('a # at the start or after a space, and the words up to the caret', () => {
    expect(at('#')).toEqual({ kind: 'hash', start: 0, query: '' });
    expect(at('see #chec')).toEqual({ kind: 'hash', start: 4, query: 'chec' });
    expect(at('Elif has it, see #tür')).toEqual({ kind: 'hash', start: 17, query: 'tür' });
    expect(at('İşte #İzmir')).toEqual({ kind: 'hash', start: 5, query: 'İzmir' });
  });

  test('a # glued to a word, a second #, or a # and a space (a heading) is not', () => {
    expect(at('C#')).toBeNull();
    expect(at('##')).toBeNull();
    expect(at('# ')).toBeNull();
    expect(at('#web release')).toBeNull();
  });

  test('a word shaped like a key’s start, in capitals', () => {
    expect(at('Blocked by WEB-')).toEqual({ kind: 'key', start: 11, query: 'WEB-' });
    expect(at('WEB-12')).toEqual({ kind: 'key', start: 0, query: 'WEB-12' });
    expect(at('see PAY2-7')).toEqual({ kind: 'key', start: 4, query: 'PAY2-7' });
  });

  test('a lower-case word, a word glued to another, or a key with a letter after its number is not', () => {
    expect(at('web-12')).toBeNull();
    expect(at('e-mail')).toBeNull();
    expect(at('xWEB-12')).toBeNull();
    expect(at('WEB-12a')).toBeNull();
    expect(at('W-1')).toBeNull();
  });

  test('/item at the start of a message, with its words', () => {
    expect(at('/item')).toEqual({ kind: 'command', start: 0, query: '' });
    expect(at('/item ')).toEqual({ kind: 'command', start: 0, query: '' });
    expect(at('/item ödeme')).toEqual({ kind: 'command', start: 0, query: 'ödeme' });
    expect(at('/ITEM web-1')).toEqual({ kind: 'command', start: 0, query: 'web-1' });
  });

  test('/item anywhere else, or as the start of another word, is not', () => {
    expect(at('/item', '', false)).toBeNull();
    expect(at('a /item')).toBeNull();
    expect(at('/items')).toBeNull();
    expect(at('/item two words')).toBeNull();
  });

  test('only at the end of a word: a caret inside one is moving through it', () => {
    expect(at('#che', 'c')).toBeNull();
    expect(at('WEB-1', '2')).toBeNull();
    expect(at('#chec', ' and more')).toEqual({ kind: 'hash', start: 0, query: 'chec' });
  });

  test('never in code: an open code span before the caret', () => {
    expect(at('`#chec')).toBeNull();
    expect(at('`code` #chec')).toEqual({ kind: 'hash', start: 7, query: 'chec' });
    expect(at('`WEB-1')).toBeNull();
  });

  test('a line break is a space: a # at the start of a later line opens it', () => {
    expect(at('first\n#se')).toEqual({ kind: 'hash', start: 6, query: 'se' });
  });

  test('words longer than a search are not a search', () => {
    expect(at(`#${'a'.repeat(100)}`)).not.toBeNull();
    expect(at(`#${'a'.repeat(101)}`)).toBeNull();
  });
});
