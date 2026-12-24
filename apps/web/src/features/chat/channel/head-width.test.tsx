/**
 * The wide window's head decides its form by its own width (D-500): narrow, it draws the views as beside a panel, so that the
 * channel's name has the room.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { mountChannel, page, type ChannelView } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';

installDom();

/** A test's document lays nothing out: the head's width is said here. */
const laidOut = (width: number): void => {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement): number {
      return this.tagName === 'HEADER' ? width : 0;
    },
  });
};

const views = (view: ChannelView): HTMLElement =>
  view.getByRole('navigation', { name: 'Channel views' });

describe('the views in a wide head', () => {
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  afterEach(() => {
    if (measured !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', measured);
  });

  test('are the questions’ glyph alone, by its name, where the head is narrow', async () => {
    laidOut(564);
    const view = await mountChannel({ messages: page([]) });
    expect(within(views(view)).queryByRole('link', { name: 'Feed' })).toBeNull();
    const questions = within(views(view)).getByRole('link', { name: 'Open questions' });
    expect(questions.textContent).toBe('');
    view.unmountAll();
  });

  test('are both, in words, where the head has the room', async () => {
    laidOut(864);
    const view = await mountChannel({ messages: page([]) });
    expect(within(views(view)).getByRole('link', { name: 'Feed' })).toBeDefined();
    expect(within(views(view)).getByRole('link', { name: 'Open questions' }).textContent).toBe(
      'Open questions',
    );
    view.unmountAll();
  });
});
