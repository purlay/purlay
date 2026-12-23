/** What counts as writing a forbidden word (D-480): whole words, whatever the case or the disguise, and Turkish read as Turkish. */
import { describe, expect, test } from 'bun:test';
import { forbiddenWordIn, foldedWord, refuseForbiddenWords } from './forbidden-words';
import { FORBIDDEN_WORDS_MAX, MESSAGE_CONTENT_MAX } from '@purlay/types';
import { AppError } from './errors';

const found = (words: readonly string[], text: string): string | null =>
  forbiddenWordIn(words, text);

describe('a forbidden word is found', () => {
  test.each([
    ['as it is', 'shit', 'well, shit.'],
    ['in capitals', 'shit', 'SHIT happens'],
    ['beside punctuation and an apostrophe', 'göt', '“göt’ün” dedi'],
    ['with a letter of another alphabet', 'shit', 'ѕhіt'],
    ['in full-width and styled letters', 'shit', 'ｓｈｉｔ 𝐬𝐡𝐢𝐭'],
    ['with an invisible character inside', 'shit', 'sh\u200Bi\u2060t'],
    ['with decorated letters', 'shit', 's̶h̶í̈t̶'],
    ['with digits and signs for letters', 'shit', '$h1t'],
    ['with an exclamation mark for a letter', 'shit', 'sh!t'],
    ['with signs at its end', 'ass', 'what an a$$'],
    ['stretched', 'shit', 'shiiiiit'],
    ['stretched where a letter is double', 'asshole', 'asssshole'],
    ['spelled out with spaces', 'shit', 'oh s h i t'],
    ['spelled out with dots', 'shit', 's.h.i.t!'],
    ['spelled out with stars', 'shit', 's*h*i*t'],
    ['spelled out after a letter on its own', 'shit', 'a - s h i t'],
    ['with signs before and after', 'shit', '!!@shit@!!'],
    ['with a letter made bold', 'shit', '**s**hit and s_h_it'],
    ['escaped', 'shit', 's\\hit'],
    ['in an address', 'shit', 'me@shit.example'],
    ['as a phrase, whatever is between its words', 'son of a bitch', 'SON  of a\nbitch!'],
    ['where the list holds digits', '1488', 'only 1488'],
    ['first in the list’s order of the text', 'two', 'two one'],
  ])('%s', (_how, word, text) => {
    expect(found(['zebra', word], text)).toBe(word);
  });

  test('in Turkish, with the capitals Turkish has', () => {
    expect(found(['pislik'], 'PİSLİK')).toBe('pislik');
    expect(found(['pislik'], 'PISLIK')).toBe('pislik');
    expect(found(['ıslık'], 'ISLIK')).toBe('ıslık');
    expect(found(['ISLIK'], 'ıslık')).toBe('ISLIK');
    expect(found(['PİSLİK'], 'pislik')).toBe('PİSLİK');
    // İ written as I and a dot above, and ş as s and a cedilla or a comma below.
    expect(found(['iş'], 'I\u0307s\u0327')).toBe('iş');
    expect(found(['iş'], 'i\u0219')).toBe('iş');
  });

  test('and answers with the list’s own spelling, the first one written', () => {
    expect(found(['One', 'Two'], 'tw0 and one')).toBe('Two');
  });
});

describe('a word that is not forbidden is not', () => {
  test.each([
    ['one that only holds it', 'ass', 'a classic assessment, Massachusetts'],
    ['its suffixed form', 'göt', 'götürdü'],
    ['i where the list has ı', 'sık', 'sik'],
    ['ı where the list has i', 'sik', 'sık'],
    ['a plain letter where the list has a Turkish one', 'göt', 'got it'],
    ['a Turkish letter where the list has a plain one', 'got', 'göt'],
    ['ş where the list has s', 'sok', 'şok'],
    ['a number', 'ass', 'room 455, or 4 5 5'],
    ['mostly a number', 'bob', '8o8'],
    ['a double letter where the list has one', 'as', 'an ass'],
    ['one letter where the list has two', 'ass', 'as it was'],
    ['a sentence’s exclamation mark', 'sexi', 'sex!'],
    ['letters of a longer spelled-out word', 'ass', 'A.S.S.O.C.'],
    ['letters spelled out before a word', 'ass', 'a s s istant'],
    ['two words that would make it', 'shit', 'sh it'],
    ['spelled out with different signs', 'shit', 's.h-i t'],
    ['a phrase in another order', 'bad word', 'word bad'],
    ['a phrase cut short', 'bad word', 'bad'],
    ['a phrase that ends inside a longer word', 'hot dog', 'hot dogma'],
    ['a longer word of letters that look alike', 'lil', 'lili'],
  ])('%s', (_how, word, text) => {
    expect(found([word], text)).toBeNull();
  });

  test('where the list is empty', () => {
    expect(found([], 'shit')).toBeNull();
  });
});

test('one form for the spellings that are the same word, and none for what holds no letter or digit', () => {
  expect(foldedWord('  Son   of A ')).toBe('son of a');
  expect(foldedWord('PİSLİK')).toBe(foldedWord('pislik'));
  expect(foldedWord('göt')).not.toBe(foldedWord('got'));
  expect(foldedWord(' \u200B ')).toBe('');
  expect(foldedWord('—!')).toBe('');
});

test('the refusal names the field and the list’s word, and no more of the text', () => {
  const refusal = ((): unknown => {
    try {
      refuseForbiddenWords(['shit'], { topic: 'about $h1t and secrets', name: null });
    } catch (error) {
      return error;
    }
    return undefined;
  })();
  expect(refusal).toBeInstanceOf(AppError);
  expect((refusal as AppError).body).toEqual({
    code: 'FORBIDDEN_WORD',
    message: 'That holds a word this workspace does not allow.',
    details: { field: 'topic', word: 'shit' },
  });
  refuseForbiddenWords(['shit'], { topic: 'about nothing', name: undefined });
});

describe('a full list over the longest message is read in a moment', () => {
  const words = Array.from(
    { length: FORBIDDEN_WORDS_MAX },
    (_, at) => `word${'abcdefghij'[at % 10] ?? ''}x${String(at)}`,
  );
  // Each spelling of one word, so that every word of the text is held against every word of the list.
  const alike = Array.from(
    { length: FORBIDDEN_WORDS_MAX },
    (_, at) => `shit${'x'.repeat(at % 50)} ${String(at)}`,
  );
  // Phrases that begin alike, so that every word of the text may begin every one of them.
  const phrases = Array.from({ length: FORBIDDEN_WORDS_MAX }, (_, at) => `shit w${String(at)}`);
  test.each([
    ['of words and signs', words, 's h i t a4$ word '],
    ['of letters spelled out', words, 'a b c d '],
    ['of exclamation marks before a word', words, '!'],
    ['of one word the whole list is like', alike, 'shitx '],
    ['of the word every phrase of the list begins with', phrases, 'shit '],
  ])('%s', (_what, list, text) => {
    const longest = `a${text.repeat(MESSAGE_CONTENT_MAX)}`.slice(0, MESSAGE_CONTENT_MAX - 2);
    const from = performance.now();
    expect(forbiddenWordIn(list, `${longest}zz`)).toBeNull();
    expect(performance.now() - from).toBeLessThan(500);
  });
});
