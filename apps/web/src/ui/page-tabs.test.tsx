/**
 * A page's tabs: one stop of Tab, the keys that choose, and the focus on the chosen tab though the page was drawn anew. Where the
 * page gives each part a link, they are links: named as a navigation, the page's own marked, each a stop of Tab.
 */
import { describe, expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import { useState } from 'react';
import { expectNoAxeViolations } from '../testing/axe';
import { installDom } from '../testing/dom';
import { expectFocusOn } from '../testing/focus';
import { person } from '../testing/user';
import { PageTabs } from './page-tabs';

installDom();

const PARTS = ['files', 'links', 'notes'] as const;
type Part = (typeof PARTS)[number];

const Page = ({ anew = false }: { readonly anew?: boolean }): React.JSX.Element => {
  const [part, setPart] = useState<Part>('files');
  return (
    <PageTabs
      // A page whose address changes with its tab may be drawn anew.
      key={anew ? part : 'same'}
      label="Show"
      value={part}
      choices={PARTS.map((value) => ({ value, label: value, glyph: 'file' as const }))}
      onChange={setPart}
      aside={<button type="button">Unread</button>}
    >
      <p>the {part}</p>
    </PageTabs>
  );
};

describe('a page’s tabs', () => {
  test('name the part under them, and are one stop of Tab', async () => {
    const view = render(<Page />);
    expect(view.getByRole('tab', { name: 'files', selected: true })).toBeDefined();
    expect(view.getByRole('tabpanel', { name: 'files' }).textContent).toBe('the files');
    await person().tab();
    expectFocusOn(view.getByRole('tab', { name: 'files' }));
    await person().tab();
    expectFocusOn(view.getByRole('button', { name: 'Unread' }));
    await expectNoAxeViolations(view.container);
  });

  test.each([false, true])(
    'the arrows, Home and End choose the tab they reach and keep the focus on it (drawn anew: %p)',
    async (anew) => {
      const view = render(<Page anew={anew} />);
      await person().tab();
      for (const [key, reached] of [
        ['ArrowRight', 'links'],
        ['End', 'notes'],
        ['ArrowRight', 'files'],
        ['ArrowLeft', 'notes'],
        ['Home', 'files'],
      ] as const) {
        await person().keyboard(`{${key}}`);
        expectFocusOn(view.getByRole('tab', { name: reached, selected: true }));
        expect(view.getByRole('tabpanel', { name: reached }).textContent).toBe(`the ${reached}`);
      }
      // Any other key is the page's.
      await person().keyboard('x');
      expectFocusOn(view.getByRole('tab', { name: 'files', selected: true }));
      await person().click(view.getByRole('tab', { name: 'links' }));
      expectFocusOn(view.getByRole('tab', { name: 'links', selected: true }));
    },
  );

  test('are links where the page gives them: no tabs to a screen reader, the page’s own marked, the page’s drawing kept', async () => {
    const view = render(
      <PageTabs
        label="Show"
        value="links"
        choices={PARTS.map((value) => ({
          value,
          label: value,
          ...(value === 'files' ? { glyph: <svg data-testid="own" aria-hidden="true" /> } : {}),
        }))}
        link={(value, tab) => <a href={`/parts/${value}`} {...tab} />}
      />,
    );
    const links = within(view.getByRole('navigation', { name: 'Show' })).getAllByRole('link');
    expect(
      links.map((link) => [
        link.textContent,
        link.getAttribute('href'),
        link.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['files', '/parts/files', null],
      ['links', '/parts/links', 'page'],
      ['notes', '/parts/notes', null],
    ]);
    expect(view.getByRole('link', { name: 'files' }).contains(view.getByTestId('own'))).toBe(true);
    expect(view.queryAllByRole('tab')).toHaveLength(0);
    expect(view.queryAllByRole('tablist')).toHaveLength(0);
    expect(view.queryAllByRole('tabpanel')).toHaveLength(0);
    for (const link of links) {
      await person().tab();
      expectFocusOn(link);
    }
    // An arrow chooses nothing: it is the page's, as on any link.
    await person().keyboard('{ArrowLeft}');
    expectFocusOn(view.getByRole('link', { name: 'notes' }));
    await expectNoAxeViolations(view.container);
  });

  test('a page left with the focus on its tabs takes none when it is opened again', async () => {
    const left = render(<Page />);
    await person().tab();
    expectFocusOn(left.getByRole('tab', { name: 'files' }));
    left.unmount();
    await Promise.resolve();
    render(<Page />);
    expectFocusOn(document.body);
  });
});
