/**
 * The views of a list are a set any view joins by its own file and one line of `ITEM_VIEWS`: here a second view, written in
 * the test, is switched to by the tabs, the arrows and the address, and drawn with the props the screen hands every view.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { ITEM_VIEWS, viewIn, type ItemView, type ItemViewProps } from './item-views';
import { ViewSwitch } from './view-tabs';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** A view as a later one would be: its own component, told the items. */
const TimelineForTest = ({ items }: ItemViewProps): React.JSX.Element => (
  <p>{`timeline of ${String(items.length)}`}</p>
);
const ListForTest = ({ items }: ItemViewProps): React.JSX.Element => (
  <p>{`list of ${String(items.length)}`}</p>
);

const VIEWS: readonly [ItemView, ...ItemView[]] = [
  {
    id: 'list',
    label: 'projects.view.list',
    glyph: 'bullet-list',
    load: () => Promise.resolve({ default: ListForTest }),
  },
  {
    id: 'timeline',
    label: 'projects.views.label',
    glyph: 'calendar',
    load: () => Promise.resolve({ default: TimelineForTest }),
  },
];

const PROPS: ItemViewProps = {
  items: [],
  members: [],
  canDelete: () => false,
  arrival: () => ({}),
  label: 'Items',
  scope: 'all',
  heading: { current: null },
};

const Harness = ({ start }: { readonly start: string }): React.JSX.Element => {
  const [search, setSearch] = useState(start);
  return (
    <ViewSwitch
      views={VIEWS}
      current={viewIn(search, VIEWS)}
      label="Views"
      onChoose={(view) => {
        setSearch(`?view=${view.id}`);
      }}
      content={PROPS}
    />
  );
};

describe('the views of a list', () => {
  test('the address names the view, the first for none or an unknown one', () => {
    expect(viewIn('?view=timeline', VIEWS).id).toBe('timeline');
    expect(viewIn('', VIEWS).id).toBe('list');
    expect(viewIn('?view=gantt', VIEWS).id).toBe('list');
    expect(viewIn('?state=open').id).toBe(ITEM_VIEWS[0].id);
  });

  test('a view added to the set gets its tab, is chosen by a click or the arrows, and draws in the panel', async () => {
    const view = await renderApp(<Harness start="" />);
    await settle();
    const tabs = view.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(view.getByRole('tabpanel').textContent).toBe('list of 0');

    await person().click(view.getByRole('tab', { name: 'Views' }));
    // The view's file is loaded the first time it is chosen.
    expect(await view.findByText('timeline of 0')).toBeDefined();
    await settle();
    expect(view.getByRole('tabpanel').textContent).toBe('timeline of 0');

    act(() => {
      view.getByRole('tab', { name: 'Views' }).focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
    // Past the last, the arrows wrap to the first, and focus goes with the choice.
    expectFocusOn(view.getByRole('tab', { name: 'List' }));
    expect(view.getByRole('tabpanel').textContent).toBe('list of 0');
    await person().keyboard('{End}');
    await settle();
    expect(view.getByRole('tabpanel').textContent).toBe('timeline of 0');
    await person().keyboard('{Home}');
    await settle();
    expect(view.getByRole('tab', { name: 'List' }).getAttribute('aria-selected')).toBe('true');
    // The chosen tab is the only one in the Tab order, and the panel is named by it.
    expect(view.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([0, -1]);
    expect(view.getByRole('tabpanel', { name: 'List' })).toBeDefined();
  });

  test('while the list is not there to draw, the panel holds what stands in for it', async () => {
    const view = await renderApp(
      <ViewSwitch
        views={VIEWS}
        current={VIEWS[0]}
        label="Views"
        onChoose={() => undefined}
        content={<p>nothing yet</p>}
      />,
    );
    await settle();
    expect(view.getByRole('tabpanel').textContent).toBe('nothing yet');
  });
});
