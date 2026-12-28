import { describe, expect, test } from 'bun:test';
import { FORBIDDEN_IN_NAME, IDEA_TITLE_MAX } from '@purlay/types';
import { ideaTitleOfMessage } from './message-title';

/** What the server's `IdeaTitle` holds a title to, counted in characters as it counts them. */
const isTitle = (title: string): boolean =>
  !FORBIDDEN_IN_NAME.test(title) && Array.from(title).length <= IDEA_TITLE_MAX;

describe('the title an idea takes from a message', () => {
  test('is its first sentence', () => {
    expect(
      ideaTitleOfMessage(
        'Bir de şu: işi başka projeye taşırken alt işler de gitsin. Geçen hafta 6 alt iş kaldı.',
      ),
    ).toBe('Bir de şu: işi başka projeye taşırken alt işler de gitsin.');
  });

  test('ends at ! ? and … too, and goes on past a dot inside a word', () => {
    expect(ideaTitleOfMessage('Ship v0.15.0 today? Then the notes.')).toBe('Ship v0.15.0 today?');
    expect(ideaTitleOfMessage('Wow! Nice.')).toBe('Wow!');
    expect(ideaTitleOfMessage('Hmm… maybe later')).toBe('Hmm…');
  });

  test('is the whole message when it has no sentence end', () => {
    expect(ideaTitleOfMessage('drag a card onto another project')).toBe(
      'drag a card onto another project',
    );
  });

  test('reads what the feed draws: no marks, a link by its label, lines as one', () => {
    expect(
      ideaTitleOfMessage('**Bold** `code` and [the doc](https://example.com)\nsecond line'),
    ).toBe('Bold code and the doc second line');
    expect(ideaTitleOfMessage('> quoted idea. rest')).toBe('quoted idea.');
    expect(ideaTitleOfMessage('- one\n- two')).toBe('one · two');
  });

  test('keeps a mention and Turkish and emoji as typed', () => {
    expect(ideaTitleOfMessage('@dogancan İyi ışık 🌙 ǅ. Sonra')).toBe('@dogancan İyi ışık 🌙 ǅ.');
  });

  test('is cut inside the limit, by character, ending in an ellipsis', () => {
    const long = '🌙'.repeat(IDEA_TITLE_MAX + 40);
    const title = ideaTitleOfMessage(long);
    expect(Array.from(title)).toHaveLength(IDEA_TITLE_MAX);
    expect(title.endsWith('…')).toBe(true);
    expect(isTitle(title)).toBe(true);
  });

  test('a sentence of exactly the limit is kept whole', () => {
    const exact = 'a'.repeat(IDEA_TITLE_MAX);
    expect(ideaTitleOfMessage(exact)).toBe(exact);
  });

  test('leaves out what a title may not hold', () => {
    const title = ideaTitleOfMessage('left\u202Eright\u2066 here');
    expect(title).toBe('leftright here');
    expect(isTitle(title)).toBe(true);
  });

  test('is empty when there are no words to give', () => {
    expect(ideaTitleOfMessage('')).toBe('');
    expect(ideaTitleOfMessage('   \n  ')).toBe('');
    expect(ideaTitleOfMessage('---')).toBe('');
    expect(ideaTitleOfMessage('\u200B\u2060')).toBe('');
  });
});
