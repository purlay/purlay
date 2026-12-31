import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { id, item } from '../testing/project-world';
import { placeUnder, type BoardPlaces } from './board-place';

installDom();

const boxed = (left: number, top: number, width: number, height: number): HTMLElement => {
  const element = document.createElement('div');
  element.getBoundingClientRect = (): DOMRect => new DOMRect(left, top, width, height);
  return element;
};

// Two places of 100 px side by side, ten apart, on a board whose own padding is 20 px each side. A holds three cards 40 px tall.
const CARDS: Readonly<Record<string, readonly SnapshotItem[]>> = {
  a: [item(1, { title: 'Kira' }), item(2, { title: 'Raf' }), item(3, { title: 'Tabela' })],
  b: [],
};
const board = boxed(0, 0, 250, 400);
board.style.padding = '0 20px';
// Its padding is read from the page's styles, which one not on the page has none of.
document.body.append(board);
const places: BoardPlaces = {
  board: { current: board },
  places: {
    current: new Map([
      ['a', boxed(20, 0, 100, 400)],
      ['b', boxed(130, 0, 100, 400)],
    ]),
  },
  cards: {
    current: new Map([1, 2, 3].map((n) => [id(n), boxed(20, (n - 1) * 40, 100, 40)] as const)),
  },
  cardsIn: (place) => CARDS[place] ?? [],
};
/** Card 9 stands on neither place: what is carried is not among the cards the pointer is read against. */
const under = (x: number, y: number, carried = id(9)): ReturnType<typeof placeUnder> =>
  placeUnder({ x, y }, places, carried);

describe('the place under the pointer', () => {
  test('is the one it is across, before the card whose middle it is above', () => {
    expect(under(60, 10)).toEqual({ over: 'a', at: 0 });
    expect(under(60, 30)).toEqual({ over: 'a', at: 1 });
    expect(under(60, 390)).toEqual({ over: 'a', at: 3 });
    expect(under(180, 10)).toEqual({ over: 'b', at: 0 });
  });

  test('the carried card is not counted among the cards it goes between', () => {
    expect(under(60, 390, id(1))).toEqual({ over: 'a', at: 2 });
    expect(under(60, 30, id(1))).toEqual({ over: 'a', at: 0 });
  });

  test('says where it is past what the card stays in, above or below it, and nothing where it stays in none', () => {
    const inBand = { ...places, homeOf: (): HTMLElement => boxed(0, 100, 250, 100) };
    expect(placeUnder({ x: 180, y: 90 }, inBand, id(1))).toEqual({ over: 'b', at: 0, away: true });
    expect(placeUnder({ x: 180, y: 150 }, inBand, id(1))).toEqual({
      over: 'b',
      at: 0,
      away: false,
    });
    expect(placeUnder({ x: 180, y: 210 }, inBand, id(1)).away).toBe(true);
  });

  test('is none between two, nor past the board', () => {
    expect(under(125, 10)).toEqual({ over: null, at: 0 });
    expect(under(260, 10)).toEqual({ over: null, at: 0 });
  });

  test('over the board’s own padding is the one against it, but only beside the board', () => {
    expect(under(5, 10)).toEqual({ over: 'a', at: 0 });
    expect(under(245, 10)).toEqual({ over: 'b', at: 0 });
    expect(under(5, 500)).toEqual({ over: null, at: 0 });
  });
});
