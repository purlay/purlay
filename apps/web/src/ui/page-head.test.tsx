/**
 * The page head (#2353): one heading on a page, whatever carries it, which takes the focus a screen gives it; and on a window
 * with a bar, a name that is read from the heading alone. Where it stands, and that it is drawn once, the browser says
 * (`page-head.e2e.ts`).
 */
import { installDom } from '../testing/dom';
import { describe, expect, test } from 'bun:test';
import { createRef } from 'react';
import { WorkPage } from '../features/projects/parts/work-page';
import { ListPage } from '../features/shell/list-page';
import { expectNoAxeViolations } from '../testing/axe';
import { expectFocusOn } from '../testing/focus';
import { renderApp } from '../testing/render';
import { PageHead } from './page-head';

installDom();

type Title = React.RefObject<HTMLHeadingElement | null>;

const pages: Readonly<Record<string, (title: Title) => React.JSX.Element>> = {
  'a list page': (title) => (
    <ListPage
      title="Fikirler"
      titleRef={title}
      lede="Sizi bekleyenler"
      actions={<button>Ekle</button>}
    >
      <p>rows</p>
    </ListPage>
  ),
  'a list page that is one of a channel’s views': (title) => (
    <ListPage title="Fikirler" titleRef={title} lede="Sizi bekleyenler" views={<nav>Akış</nav>}>
      <p>rows</p>
    </ListPage>
  ),
  'a Projects page': (title) => (
    <WorkPage title="Fikirler">
      <PageHead title="Fikirler" titleRef={title} actions={<button>Ekle</button>}>
        <p>Sizi bekleyenler</p>
      </PageHead>
    </WorkPage>
  ),
};

describe('the page head', () => {
  test.each(Object.entries(pages))('%s has one heading, read once', async (_what, draw) => {
    const title = createRef<HTMLHeadingElement>();
    const { container, getAllByRole, getAllByText, getByText } = await renderApp(draw(title));
    expect(getAllByRole('heading', { level: 1 }).map((each) => each.textContent)).toEqual([
      'Fikirler',
    ]);
    const read = getAllByText('Fikirler').filter(
      (each) => each.closest('[aria-hidden="true"]') === null,
    );
    expect(read.map((each) => each.tagName)).toEqual(['H1']);
    expect(getByText('Sizi bekleyenler')).not.toBeNull();
    await expectNoAxeViolations(container);
  });

  test('of a narrow line of views holds two controls’ room after the track, as a channel’s does', async () => {
    const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get: () => 564,
    });
    try {
      const { container } = await renderApp(
        <ListPage title="Fikirler" views={<nav>Akış</nav>}>
          <p>rows</p>
        </ListPage>,
      );
      expect(container.querySelectorAll('header span.size-control')).toHaveLength(2);
    } finally {
      if (measured !== undefined)
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', measured);
    }
  });

  test.each(Object.entries(pages))('%s gives its heading the focus', async (_what, draw) => {
    const title = createRef<HTMLHeadingElement>();
    const { getByRole } = await renderApp(draw(title));
    title.current?.focus();
    expectFocusOn(getByRole('heading', { level: 1 }));
  });
});
