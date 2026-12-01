/**
 * A row's settle (a reaction counted, an edit landing): played once when what it shows changes while the feed is live, and
 * taken off when its own animation ends, not when one inside it does.
 */
import { describe, expect, test } from 'bun:test';
import { useRef } from 'react';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { FeedLiveProvider, useFeedSettle } from './feed-motion';

installDom();

const SETTLE = 'animate-feed-settle';

const Row = ({ signature }: { readonly signature: string }): React.JSX.Element => {
  const element = useRef<HTMLDivElement>(null);
  useFeedSettle(element, signature);
  return (
    <div ref={element} data-testid="row">
      <span data-testid="inside">{signature}</span>
    </div>
  );
};

const aFeed = (live: boolean, signature: string): React.JSX.Element => (
  <FeedLiveProvider value={() => live}>
    <Row signature={signature} />
  </FeedLiveProvider>
);

describe('a row that settles', () => {
  test('plays when what it shows changes, and stops when its own animation ends, not one inside it', () => {
    const view = render(aFeed(true, 'one reaction'));
    const row = view.getByTestId('row');
    expect(row.classList.contains(SETTLE)).toBe(false);
    view.rerender(aFeed(true, 'two reactions'));
    expect(row.classList.contains(SETTLE)).toBe(true);
    view.getByTestId('inside').dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(row.classList.contains(SETTLE)).toBe(true);
    row.dispatchEvent(new Event('animationend'));
    expect(row.classList.contains(SETTLE)).toBe(false);
  });

  test('while the feed is not live, a change is drawn still', () => {
    const view = render(aFeed(false, 'one reaction'));
    view.rerender(aFeed(false, 'two reactions'));
    expect(view.getByTestId('row').classList.contains(SETTLE)).toBe(false);
  });

  test('a row drawn outside any feed (a search result, a thread preview) never moves', () => {
    const view = render(<Row signature="one reaction" />);
    view.rerender(<Row signature="two reactions" />);
    expect(view.getByTestId('row').classList.contains(SETTLE)).toBe(false);
  });
});
