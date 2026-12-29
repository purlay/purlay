/** A choice's options changed by two people at once (#2483): what each did stands, and nobody's is sent back as it was. */
import { describe, expect, test } from 'bun:test';
import { OPTION_LIST } from './field-form';
import type { DraftOption } from './field-rules';

const option = (id: string, name = id, tone: DraftOption['tone'] = 'blue'): DraftOption => ({
  id,
  name,
  tone,
});
const OVER = [option('a'), option('b'), option('c')];

describe('a person’s options laid on what is saved now', () => {
  test('keep the option somebody else added, and the one they removed stays gone though it was renamed here', () => {
    const mine = [option('a', 'mine'), option('b', 'mine too'), option('c')];
    const now = [option('a'), option('c'), option('d')];
    expect(OPTION_LIST.lay(OVER, mine, now)).toEqual([
      option('a', 'mine'),
      option('c'),
      option('d'),
    ]);
  });

  test('change of an option only what the person changed: its name here, its tone there', () => {
    const now = [option('a', 'a', 'red'), option('b'), option('c')];
    expect(OPTION_LIST.lay(OVER, [option('a', 'mine'), option('b'), option('c')], now)[0]).toEqual(
      option('a', 'mine', 'red'),
    );
    expect(
      OPTION_LIST.lay(
        OVER,
        [option('a', 'a', 'pink'), option('b'), option('c')],
        [option('a', 'theirs'), option('b'), option('c')],
      )[0],
    ).toEqual(option('a', 'theirs', 'pink'));
  });

  test('take out what the person took out, one a save made half way too', () => {
    const over = [...OVER, option('made')];
    expect(OPTION_LIST.lay(over, [option('a'), option('c')], over)).toEqual([
      option('a'),
      option('c'),
    ]);
  });
});
