/**
 * The words a convert and a similar-idea search are made of (D-450 §3, §11, plan PR 5): the description of the work an idea
 * becomes, in the converter's language and within the item's limit, and the words of a title a similar idea is found by.
 */
import { describe, expect, test } from 'bun:test';
import { IDEA_SIMILAR_WORDS_MAX, WORK_ITEM_BODY_MAX } from '@purlay/types';
import { workDescription } from './idea-convert';
import { titleWords } from './idea-similar';

const anIdea = {
  number: 59,
  kind: 'idea',
  note: null,
  severity: null,
  environment: null,
  steps: null,
  expected: null,
  actual: null,
} as const;

describe('the description of the work an idea becomes', () => {
  test('an idea with no reason and no note is its key and the Yap alone', () => {
    expect(workDescription(anIdea, null, 'en')).toBe('Idea: F-59\nDecision: Do');
  });

  test('a bug says each field it has, in Turkish, the reason under the Yap and the note before the fields', () => {
    const bug = {
      ...anIdea,
      kind: 'bug',
      note: 'Sadece Safari’de.',
      environment: 'Safari 18',
      steps: ['Aç', 'Bak'],
      actual: '11:00',
    };
    expect(workDescription(bug, 'Müşteri şikâyeti', 'tr')).toBe(
      [
        'Fikir: F-59\nKarar: Yap\nMüşteri şikâyeti',
        'Sadece Safari’de.',
        'Ortam: Safari 18',
        'Adımlar:\n1. Aç\n2. Bak',
        'Olan:\n11:00',
      ].join('\n\n'),
    );
  });

  test('past the limit it is cut at the limit in characters, an emoji never split, the key kept', () => {
    const long = workDescription({ ...anIdea, note: '🚀'.repeat(WORK_ITEM_BODY_MAX) }, null, 'en');
    expect(Array.from(long)).toHaveLength(WORK_ITEM_BODY_MAX);
    expect(long.startsWith('Idea: F-59\nDecision: Do\n\n🚀')).toBe(true);
    expect(long.endsWith('🚀…')).toBe(true);
  });

  test('exactly at the limit it is kept whole', () => {
    const head = 'Idea: F-59\nDecision: Do\n\n';
    const note = 'ş'.repeat(WORK_ITEM_BODY_MAX - head.length);
    expect(workDescription({ ...anIdea, note }, null, 'en')).toBe(`${head}${note}`);
  });
});

describe('the words a similar idea is found by', () => {
  test('runs of letters and digits of three characters or more, each once whatever its case, in the order typed', () => {
    expect(titleWords('Karanlık mod ve KARANLIK tema: v2 iOS 18')).toEqual([
      'Karanlık',
      'mod',
      'tema',
      'iOS',
    ]);
  });

  test('a Turkish dotted and dotless I are told apart as Turkish tells them, so İzmir and izmir are one word', () => {
    expect(titleWords('İzmir izmir IZMIR')).toEqual(['İzmir', 'IZMIR']);
  });

  test('a % or _ is no part of a word, and a title of none is no words', () => {
    expect(titleWords('foo%_bar')).toEqual(['foo', 'bar']);
    expect(titleWords('%%% __ ve')).toEqual([]);
  });

  test('at most the first eight words', () => {
    const words = Array.from(
      { length: IDEA_SIMILAR_WORDS_MAX + 3 },
      (_, at) => `kelime${String(at)}`,
    );
    expect(titleWords(words.join(' '))).toEqual(words.slice(0, IDEA_SIMILAR_WORDS_MAX));
  });
});
