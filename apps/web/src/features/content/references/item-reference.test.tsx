/**
 * A reference to a work item in a message or a description, as the reader sees it (D-391): a chip drawn live from the one
 * resolve for the whole screen, its key, title and status mark; one neutral "Unavailable" chip for an id the reader may not
 * see, which names nothing of the item; the label its author typed wherever no chip can be drawn.
 */
import { describe, expect, test } from 'bun:test';
import { useEffect, useState } from 'react';
import { act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeResponse, ReferencedItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { accountAccessChanged, workspaceAccessChanged } from '../../../data/access-change';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi, IDS, ALICE } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { renderContent } from '../render-content';

installDom();

const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const LOGIN = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const GONE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b72';
const DONE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b73';
const OLD = '0199155c-8100-7b7f-8c11-2a4d3f9e1b74';

const ref = (id: string, label = 'WEB-12'): string => `[${label}](purlay:item/${id})`;

const anItem = (over: Partial<ReferencedItem> = {}): ReferencedItem => ({
  id: LOGIN,
  key: 'WEB-12',
  title: 'Fix login',
  state: 'open',
  statusName: 'In progress',
  statusTone: 'blue',
  statusGlyph: 'half',
  assigneeId: ALICE.id,
  dueOn: '2026-12-31',
  projectId: PROJECT,
  projectName: 'Web',
  archived: false,
  ...over,
});

const withProjects = (): MeResponse => ({ ...aSession(), modules: ['chat', 'projects'] });

/** One turn for the batch's flush, then the answer and React's commit of it. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const waitFor = async (milliseconds: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
  });
};

const show = async (
  content: string,
  referencedItems: Api['referencedItems'],
  {
    locale = 'en',
    session = withProjects(),
  }: { readonly locale?: 'en' | 'tr'; readonly session?: MeResponse } = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        {renderContent(content)}
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi({ me: () => Promise.resolve(session), referencedItems }), locale },
  );
  await settle();
  return view;
};

/** A resolve that answers what it knows and records each ask. */
const aResolve = (
  known: readonly ReferencedItem[],
): { readonly asked: (readonly string[])[]; readonly referencedItems: Api['referencedItems'] } => {
  const asked: (readonly string[])[] = [];
  const referencedItems: Api['referencedItems'] = (workspaceId, ids) => {
    expect(workspaceId).toBe(IDS.workspace);
    asked.push(ids);
    return Promise.resolve(known.filter((item) => ids.includes(item.id)));
  };
  return { asked, referencedItems };
};

const chips = (view: Awaited<ReturnType<typeof show>>): HTMLElement[] =>
  Array.from(view.container.querySelectorAll<HTMLElement>('[data-item-reference]'));

describe('a reference chip', () => {
  test('every reference of a text is one request, each id once, and each draws its key, title and status', async () => {
    const { asked, referencedItems } = aResolve([
      anItem(),
      anItem({
        id: DONE,
        key: 'WEB-9',
        title: 'Ship it',
        state: 'done',
        statusName: 'Done',
        statusTone: 'green',
        statusGlyph: 'check',
      }),
    ]);
    const view = await show(
      `${ref(LOGIN)} blocks ${ref(DONE, 'WEB-9')}, and ${ref(LOGIN)} again`,
      referencedItems,
    );
    expect(asked).toEqual([[LOGIN, DONE]]);
    const login = view.getAllByRole('link', { name: 'WEB-12, Fix login, In progress' });
    expect(login).toHaveLength(2);
    expect(login[0]?.querySelector('[data-title]')?.textContent).toBe('Fix login');
    expect(login[0]?.getAttribute('href')).toBe(`/w/acme/projects/p/${PROJECT}?item=${LOGIN}`);
    expect(view.getByRole('link', { name: 'WEB-9, Ship it, Done' })).toBeTruthy();
    // The status's own mark, the Board's: half for under way, a check for done.
    expect(chips(view).map((chip) => chip.dataset['glyph'])).toEqual(['half', 'check', 'half']);
    // The check is cut out of its disc in the chip's own fill, not the page's.
    expect(chips(view)[1]?.querySelector('path')?.getAttribute('class')).toContain(
      'stroke-pill-green-bg',
    );
    await expectNoAxeViolations(view.container);
  });

  test('an id the reader may not see is one neutral “Unavailable” chip with the author’s label and nothing of the item', async () => {
    const { referencedItems } = aResolve([]);
    const view = await show(`see ${ref(GONE, 'HR-4')}`, referencedItems);
    const [chip] = chips(view);
    expect(chip?.dataset['itemReference']).toBe('unavailable');
    expect(chip?.textContent).toBe('HR-4 Unavailable');
    expect(view.queryByRole('link')).toBeNull();
    expect(chip?.tabIndex).toBe(-1);
  });

  test('while the batch is out the label the body holds shows at once, with a placeholder for the title', async () => {
    let answer: (items: readonly ReferencedItem[]) => void = () => undefined;
    const view = await show(
      ref(LOGIN),
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const [chip] = chips(view);
    expect(chip?.dataset['itemReference']).toBe('loading');
    // The key is shown at once; a screen reader hears that the rest is on its way.
    expect(chip?.querySelector('.font-mono')?.textContent).toBe('WEB-12');
    expect(chip?.textContent).toContain('WEB-12, loading');
    act(() => {
      answer([anItem()]);
    });
    await settle();
    expect(view.getByRole('link', { name: 'WEB-12, Fix login, In progress' })).toBeTruthy();
  });

  test('an item of an archived project keeps its link, its title struck, and says so', async () => {
    const { referencedItems } = aResolve([anItem({ id: OLD, archived: true })]);
    const view = await show(ref(OLD), referencedItems);
    const link = view.getByRole('link', {
      name: 'WEB-12, Fix login, In progress, archived project',
    });
    expect(link.querySelector('[data-title]')?.className).toContain('line-through');
  });

  test('an item in no project is its title alone, and opens where the items with no project are', async () => {
    const { referencedItems } = aResolve([
      anItem({
        key: null,
        projectId: null,
        projectName: null,
        statusName: null,
        statusTone: null,
        statusGlyph: null,
      }),
    ]);
    const view = await show(ref(LOGIN), referencedItems);
    const link = view.getByRole('link', { name: 'Fix login, Not done' });
    expect(link.getAttribute('href')).toBe(`/w/acme/projects/none?item=${LOGIN}`);
    expect(chips(view)[0]?.dataset['glyph']).toBe('dashed');
  });

  test('a workspace whose resolve is a route nobody has draws the labels, and is not asked again', async () => {
    let asks = 0;
    const closed: Api['referencedItems'] = () => {
      asks += 1;
      return Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'Not found.'));
    };
    // A second text arrives later, as a new message would: its reference is not asked for either.
    const Later = (): React.ReactNode => {
      const [shown, setShown] = useState(false);
      useEffect(() => {
        const timer = setTimeout(() => {
          setShown(true);
        }, 20);
        return (): void => {
          clearTimeout(timer);
        };
      }, []);
      return shown ? renderContent(`and ${ref(DONE, 'WEB-9')}`) : null;
    };
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          {renderContent(`see ${ref(LOGIN)}`)}
          <Later />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({ me: () => Promise.resolve(withProjects()), referencedItems: closed }),
      },
    );
    await settle();
    await waitFor(50);
    await settle();
    expect(chips(view)).toHaveLength(0);
    expect(view.container.textContent).toBe('see WEB-12and WEB-9');
    expect(asks).toBe(1);
  });

  test('a workspace closed to the reader is asked again once its access changes (a guest let into projects)', async () => {
    let open = false;
    let asks = 0;
    const referencedItems: Api['referencedItems'] = () => {
      asks += 1;
      return open
        ? Promise.resolve([anItem()])
        : Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'Not found.'));
    };
    const view = await show(`see ${ref(LOGIN)}`, referencedItems);
    expect(chips(view)).toHaveLength(0);
    expect(asks).toBe(1);
    // The server says the workspace's access changed (`WORKSPACE_UPDATED`, `accessChanged`): what was closed is asked again.
    open = true;
    act(() => {
      workspaceAccessChanged(view.world.client, IDS.workspace);
    });
    await settle();
    expect(asks).toBe(2);
    expect(view.getByRole('link', { name: 'WEB-12, Fix login, In progress' })).toBeTruthy();
  });

  test('a workspace closed to the reader is asked again when its modules change', async () => {
    let open = false;
    let asks = 0;
    const referencedItems: Api['referencedItems'] = () => {
      asks += 1;
      return open
        ? Promise.resolve([anItem()])
        : Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'Not found.'));
    };
    const view = await show(`see ${ref(LOGIN)}`, referencedItems);
    expect(asks).toBe(1);
    // The session read again grants the workspace another set of modules: what was closed is asked again.
    open = true;
    const before = withProjects();
    act(() => {
      accountAccessChanged(view.world.client, { ...before, modules: ['chat'] }, before);
    });
    await settle();
    expect(asks).toBe(2);
    expect(view.getByRole('link', { name: 'WEB-12, Fix login, In progress' })).toBeTruthy();
  });

  test('a failed resolve draws the label, never “Unavailable”: a network failure says nothing of the item', async () => {
    const view = await show(ref(LOGIN), () => Promise.reject(new TypeError('offline')));
    expect(chips(view)).toHaveLength(0);
    expect(view.container.textContent).toBe('WEB-12');
  });

  test('outside a workspace (release notes, a bare preview) a reference is its label and asks nothing', async () => {
    const view = await renderApp(<>{renderContent(`see ${ref(LOGIN)}`)}</>);
    expect(view.container.textContent).toBe('see WEB-12');
    expect(view.container.querySelector('[data-item-reference]')).toBeNull();
  });

  test('the author’s label is drawn without the controls that could reorder it', async () => {
    const { referencedItems } = aResolve([]);
    const view = await show(ref(GONE, 'WEB‮-21'), referencedItems);
    expect(chips(view)[0]?.textContent).toBe('WEB-21 Unavailable');
  });

  test('Turkish words for the status-less, the unavailable and the loading', async () => {
    const { referencedItems } = aResolve([
      anItem({ statusName: null, statusTone: null, statusGlyph: null, state: 'done' }),
    ]);
    const view = await show(`${ref(LOGIN)} ${ref(GONE, 'HR-4')}`, referencedItems, {
      locale: 'tr',
    });
    expect(view.getByRole('link', { name: 'WEB-12, Fix login, Bitti' })).toBeTruthy();
    expect(chips(view)[1]?.textContent).toBe('HR-4 Erişilemiyor');
  });
});

describe('a reference’s hover card', () => {
  test('a click on the chip opens the item’s panel in the page, and a status changed since settles its mark in', async () => {
    let status: Partial<ReferencedItem> = {};
    const referencedItems: Api['referencedItems'] = () => Promise.resolve([anItem(status)]);
    const view = await show(ref(LOGIN), referencedItems);
    const chip = view.getByRole('link', { name: 'WEB-12, Fix login, In progress' });
    expect(chip.querySelector('.animate-mark-settle')).toBeNull();
    fireEvent.click(chip);
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${PROJECT}?item=${LOGIN}`);
    // The item moves on under the reader: the chip's mark is the new status's, and settles in.
    status = { statusName: 'Done', statusTone: 'green', statusGlyph: 'check', state: 'done' };
    await act(async () => {
      await view.world.client.invalidateQueries({ queryKey: ['work-items'] });
    });
    await settle();
    const done = view.getByRole('link', { name: 'WEB-12, Fix login, Done' });
    expect(done.querySelector('.animate-mark-settle')).not.toBeNull();
  });

  test('says nobody, no due day and an archived project; keeps open while the pointer crosses to it; Open goes there', async () => {
    const { referencedItems } = aResolve([
      anItem({ assigneeId: null, dueOn: null, archived: true }),
    ]);
    const view = await show(ref(LOGIN), referencedItems);
    const chip = view.getByRole('link', { name: /archived project$/ });
    fireEvent.pointerEnter(chip, { pointerType: 'mouse' });
    await waitFor(450);
    await settle();
    const card = view.getByRole('group', { name: 'Fix login' });
    expect(card.textContent).toContain('Nobody');
    expect(card.textContent).toContain('No due date');
    expect(card.textContent).toContain('Archived project');
    // Leaving the chip for the card does not close it; leaving the card does, a moment later.
    fireEvent.pointerLeave(chip, { pointerType: 'mouse' });
    fireEvent.pointerEnter(card);
    await waitFor(150);
    expect(view.queryByRole('group', { name: 'Fix login' })).not.toBeNull();
    fireEvent.click(view.getByRole('link', { name: 'Open' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${PROJECT}?item=${LOGIN}`);
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
  });

  test('an assignee no longer in the workspace is “a former member”; leaving card and chip closes it', async () => {
    const { referencedItems } = aResolve([
      anItem({ assigneeId: '00000000-0000-4000-8000-0000000000f9' }),
    ]);
    const view = await show(ref(LOGIN), referencedItems);
    const chip = view.getByRole('link', { name: 'WEB-12, Fix login, In progress' });
    fireEvent.pointerEnter(chip, { pointerType: 'mouse' });
    await waitFor(450);
    await settle();
    const card = view.getByRole('group', { name: 'Fix login' });
    expect(card.textContent).toContain('A former member');
    fireEvent.pointerLeave(card);
    await waitFor(150);
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
  });

  test('a pointer resting on the chip for 400ms shows the item: title, status, assignee, due day, project and Open', async () => {
    const { referencedItems } = aResolve([anItem()]);
    const view = await show(ref(LOGIN), referencedItems);
    const user = userEvent.setup({ document });
    const chip = view.getByRole('link', { name: 'WEB-12, Fix login, In progress' });
    await user.hover(chip);
    await waitFor(200);
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
    await waitFor(300);
    await settle();
    const card = view.getByRole('group', { name: 'Fix login' });
    expect(card.textContent).toContain('In progress');
    expect(card.textContent).toContain(ALICE.displayName);
    expect(card.textContent).toContain('Dec 31, 2026');
    expect(card.textContent).toContain('Web');
    const open = view.getByRole('link', { name: 'Open' });
    expect(open.getAttribute('href')).toBe(chip.getAttribute('href'));
    expect(chip.getAttribute('aria-describedby')).toBe(card.id);
    await expectNoAxeViolations(view.baseElement);
    // Escape closes the card and only the card: the chip keeps its place.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await settle();
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
  });

  test('keyboard focus shows it too, and leaving the chip hides it', async () => {
    const { referencedItems } = aResolve([anItem()]);
    const view = await show(ref(LOGIN), referencedItems);
    const user = userEvent.setup({ document });
    await user.tab();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'WEB-12, Fix login, In progress',
    );
    await waitFor(450);
    expect(view.getByRole('group', { name: 'Fix login' })).toBeTruthy();
    // A press in the card keeps the focus on the chip, so the card stays for the click it begins.
    const open = view.getByRole('link', { name: 'Open' });
    expect(fireEvent.pointerDown(open)).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'WEB-12, Fix login, In progress',
    );
    await user.tab();
    await settle();
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
  });

  test('a touch never opens it: a tap is the chip’s click, nothing to hover', async () => {
    const { referencedItems } = aResolve([anItem()]);
    const view = await show(ref(LOGIN), referencedItems);
    const chip = view.getByRole('link', { name: 'WEB-12, Fix login, In progress' });
    fireEvent.pointerEnter(chip, { pointerType: 'touch' });
    await waitFor(450);
    expect(view.queryByRole('group', { name: 'Fix login' })).toBeNull();
  });

  test('when the members cannot be read, the assignee is “Unknown”, not a placeholder that never ends', async () => {
    const { referencedItems } = aResolve([anItem()]);
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          {renderContent(ref(LOGIN))}
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          me: () => Promise.resolve(withProjects()),
          referencedItems,
          members: () => Promise.reject(new ApiError(500, 'INTERNAL', 'Broken.')),
        }),
      },
    );
    await settle();
    const chip = view.getByRole('link', { name: 'WEB-12, Fix login, In progress' });
    fireEvent.pointerEnter(chip, { pointerType: 'mouse' });
    await waitFor(450);
    await settle();
    const card = view.getByRole('group', { name: 'Fix login' });
    expect(card.textContent).toContain('Unknown');
    expect(card.querySelector('[aria-hidden="true"].bg-surface-200')).toBeNull();
  });

  test('an unavailable chip has no card', async () => {
    const { referencedItems } = aResolve([]);
    const view = await show(ref(GONE, 'HR-4'), referencedItems);
    const [chip] = chips(view);
    if (chip === undefined) throw new Error('no chip');
    fireEvent.pointerEnter(chip, { pointerType: 'mouse' });
    await waitFor(450);
    expect(view.queryByRole('group')).toBeNull();
  });
});
