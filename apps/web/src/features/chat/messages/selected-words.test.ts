/** The words a quote takes from a selection (D-213), and never an item's title a chip drew there (D-391). */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { selectedIn } from './selected-words';

installDom();

const MESSAGE = '0199155c-6201-7b7f-8c11-2a4d3f9e1b70';

const aMessage = (html: string): HTMLElement => {
  const row = document.createElement('article');
  row.setAttribute('data-message-id', MESSAGE);
  row.innerHTML = html;
  document.body.replaceChildren(row);
  return row;
};

const select = (from: Node, fromOffset: number, to: Node, toOffset: number): void => {
  const range = document.createRange();
  range.setStart(from, fromOffset);
  range.setEnd(to, toOffset);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

describe('the words selected in a message', () => {
  test('are the selection’s, inside the message', () => {
    const row = aMessage('<p>Release is on hold</p>');
    const text = row.querySelector('p')?.firstChild;
    if (text === null || text === undefined) throw new Error('no text');
    select(text, 0, text, 7);
    expect(selectedIn(MESSAGE)).toBe('Release');
  });

  test('are none when the selection takes in a reference’s chip: the whole message is quoted, which holds its label alone', () => {
    const row = aMessage(
      '<p>Until <a data-item-reference="item" href="/x"><span>WEB-12</span> <span data-title="">Secret title</span></a> is fixed</p>',
    );
    const paragraph = row.querySelector('p');
    if (paragraph === null) throw new Error('no paragraph');
    select(paragraph, 0, paragraph, paragraph.childNodes.length);
    expect(selectedIn(MESSAGE)).toBeNull();
  });

  test('are none for a selection elsewhere, or collapsed', () => {
    const row = aMessage('<p>words</p>');
    const text = row.querySelector('p')?.firstChild;
    if (text === null || text === undefined) throw new Error('no text');
    select(text, 2, text, 2);
    expect(selectedIn(MESSAGE)).toBeNull();
    expect(selectedIn('0199155c-6202-7b7f-8c11-2a4d3f9e1b70')).toBeNull();
  });
});
