/**
 * Fikirler's lists (D-451, D-452): the Awaiting and Decisions tabs with their groups and rows, the filters and the order on the
 * address, the empty, loading and failed states, Show more, the arrows and the single keys among the rows (a digit is a step
 * of the focused idea's score), and where the focus goes when the panel gives it up or a decision moves the idea out.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { Idea, IdeaPage } from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { openIdeas, press, reasonOf } from '../testing/idea-screen-world';
import { aDecidedIdea, aDecision, anIdea } from '../testing/idea-world';
import { clearToasts, leave, MEMBERS, must, settle } from '../testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
});

type View = Awaited<ReturnType<typeof openIdeas>>['view'];
type ListQuery = Parameters<Api['ideas']>[1];

const rowOf = (idea: Idea): HTMLElement =>
  must(document.querySelector<HTMLElement>(`[data-idea-row="${idea.id}"]`));

const focusRow = (idea: Idea): void => {
  act(() => {
    rowOf(idea).focus();
  });
};

const addressOf = (view: View): string => view.world.history.stack.at(-1) ?? '';

const choose = async (view: View, menu: RegExp, choice: string): Promise<void> => {
  await person().click(view.getByRole('button', { name: menu }));
  await person().click(await view.findByRole('menuitemradio', { name: choice }));
  await settle();
};

const SCORED = {
  impact: 1,
  effort: 2,
  confidence: 3,
  scoredBy: null,
  scoredAt: '2026-12-19T10:00:00.000Z',
} as const;

describe('the tabs and their rows', () => {
  test('Awaiting groups what is new apart from what is being evaluated, each row saying what it is', async () => {
    const author = must(MEMBERS[0]).user;
    const fresh = anIdea({ title: 'Yeni fikir', authorId: author.id, voteCount: 3, voted: true });
    const bug = anIdea({
      title: 'Orta hata',
      detail: {
        kind: 'bug',
        severity: 'medium',
        environment: null,
        steps: null,
        expected: null,
        actual: null,
      },
    });
    const plainBug = anIdea({
      title: 'Önemsiz hata',
      detail: {
        kind: 'bug',
        severity: null,
        environment: null,
        steps: null,
        expected: null,
        actual: null,
      },
    });
    const scored = anIdea({ title: 'Puanlanmış', state: { status: 'evaluating' }, score: SCORED });
    const returned = anIdea({ title: 'Geri gelen', returnedAt: '2026-12-19T09:00:00.000Z' });
    const { view } = await openIdeas([fresh, bug, plainBug, returned, scored], {
      members: () => Promise.resolve([...MEMBERS]),
    });
    expect(view.getByRole('heading', { name: /^New/ }).textContent).toContain('4');
    expect(view.getByRole('heading', { name: /^Evaluating/ }).textContent).toContain('1');
    expect(within(rowOf(fresh)).getByText('Ayşe Yılmaz', { exact: false })).toBeTruthy();
    expect(within(rowOf(fresh)).getByText('3', { selector: '[aria-hidden="true"]' })).toBeTruthy();
    expect(within(rowOf(bug)).getByText('Medium')).toBeTruthy();
    expect(within(rowOf(plainBug)).getByText('None')).toBeTruthy();
    expect(within(rowOf(scored)).getByText('1.5', { exact: false })).toBeTruthy();
    expect(within(rowOf(fresh)).getByText('Not scored')).toBeTruthy();
    expect(within(rowOf(returned)).getByText('Back from Later')).toBeTruthy();
    expect(within(rowOf(bug)).getByText('Deleted user', { exact: false })).toBeTruthy();
    await leave({ view });
  });

  test('Decisions groups by the decision, a row saying its reason’s first line and a Later its day', async () => {
    const done = aDecidedIdea('do', { title: 'Yapılacak' });
    const later = aDecidedIdea('later', { title: 'Sonraki' });
    const no = aDecidedIdea('no', { title: 'Hayır' });
    const withReason = {
      ...no,
      state: { status: 'decided', decision: aDecision('no', 'İlk satır\nİkinci satır') },
    } as Idea;
    const { view } = await openIdeas([done, later, withReason], {}, '?tab=decided');
    for (const group of [/^Do/, /^Later/, /^No/])
      expect(view.getByRole('heading', { name: group })).toBeTruthy();
    // Its first line shown, cut where it must be: the whole reason, and the whole title, are each its tooltip.
    const reason = within(rowOf(withReason)).getByText('İlk satır');
    expect(reason.getAttribute('title')).toBe('İlk satır\nİkinci satır');
    expect(within(rowOf(withReason)).getByText('Hayır').getAttribute('title')).toBe('Hayır');
    expect(within(rowOf(withReason)).queryByText('İkinci satır')).toBeNull();
    expect(within(rowOf(later)).getByText(/^Back on /)).toBeTruthy();
    expect(view.getByRole('link', { name: 'Decisions' }).getAttribute('aria-current')).toBe('page');
    await leave({ view });
  });

  test('a tab’s link goes to its own address, with its own order, and nothing open', async () => {
    const waiting = anIdea({ title: 'Bekliyor' });
    const decided = aDecidedIdea('do', { title: 'Karar' });
    const { view } = await openIdeas([waiting, decided], {}, `?idea=${waiting.id}&kind=idea`);
    await person().click(view.getByRole('link', { name: 'Decisions' }));
    await settle();
    expect(addressOf(view)).toContain('tab=decided');
    expect(addressOf(view)).toContain('kind=idea');
    expect(addressOf(view)).not.toContain('idea=0');
    expect(view.getByRole('heading', { name: /^Do/ })).toBeTruthy();
    await leave({ view });
  });
});

describe('the filters and the order', () => {
  test('Type, Source and Sort each go to the address and to the question asked, and All lets a filter go', async () => {
    const asked: ListQuery[] = [];
    const { view } = await openIdeas([anIdea()], {
      ideas: (_workspace, query) => {
        asked.push(query);
        return Promise.resolve({ data: [anIdea()], nextCursor: null });
      },
    });
    await choose(view, /^Type/, 'Bug');
    expect(addressOf(view)).toContain('kind=bug');
    expect(asked.at(-1)).toMatchObject({ view: 'awaiting', kind: 'bug' });
    await choose(view, /^Source/, 'Chat');
    expect(addressOf(view)).toContain('source=chat');
    expect(asked.at(-1)).toMatchObject({ kind: 'bug', source: 'chat' });
    await choose(view, /^Sort/, 'Votes');
    expect(addressOf(view)).toContain('sort=votes');
    expect(asked.at(-1)).toMatchObject({ sort: 'votes' });
    await choose(view, /^Type/, 'All');
    expect(addressOf(view)).not.toContain('kind=');
    expect(asked.at(-1)).not.toHaveProperty('kind');
    await leave({ view });
  });

  test('a filter closes the open panel, and the screen says which are on', async () => {
    const idea = anIdea();
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await choose(view, /^Source/, 'Phone');
    expect(addressOf(view)).not.toContain(`idea=${idea.id}`);
    expect(view.getByRole('button', { name: /^Source/ }).textContent).toContain('Phone');
    await leave({ view });
  });
});

describe('when there is nothing to show', () => {
  test('an empty Awaiting offers New idea, which opens the dialog', async () => {
    const { view } = await openIdeas([]);
    expect(view.getByText('No ideas awaiting a decision')).toBeTruthy();
    const offered = view.getAllByRole('button', { name: 'New idea' });
    expect(offered).toHaveLength(2);
    await person().click(must(offered[1]));
    await settle();
    expect(addressOf(view)).toContain('new=idea');
    expect(view.getByRole('dialog', { name: 'New idea' })).toBeTruthy();
    await leave({ view });
  });

  test('an empty Decisions says so and offers nothing to write', async () => {
    const { view } = await openIdeas([], {}, '?tab=decided');
    expect(view.getByText('No decisions yet')).toBeTruthy();
    expect(view.getAllByRole('button', { name: 'New idea' })).toHaveLength(1);
    await leave({ view });
  });

  test('a filter that leaves nothing says so, and Clear filters brings every idea back', async () => {
    const idea = anIdea({ title: 'Görünür' });
    const { view } = await openIdeas(
      [idea],
      {
        ideas: (_workspace, query) =>
          Promise.resolve({
            data: query.kind === undefined ? [idea] : [],
            nextCursor: null,
          }),
      },
      '?kind=bug&source=chat',
    );
    expect(view.getByText('No ideas with these filters')).toBeTruthy();
    await person().click(view.getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(addressOf(view)).not.toContain('kind=');
    expect(addressOf(view)).not.toContain('source=');
    expect(rowOf(idea)).toBeTruthy();
    await leave({ view });
  });

  test('while it reads the list says it is loading; a read that failed says so and reads again on Retry', async () => {
    const waiting = await openIdeas([], { ideas: () => new Promise(() => undefined) });
    expect(waiting.view.getByText('Loading ideas')).toBeTruthy();
    await leave(waiting);
    let reads = 0;
    const idea = anIdea({ title: 'Sonunda' });
    const { view } = await openIdeas([idea], {
      ideas: () => {
        reads += 1;
        return reads === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'No.'))
          : Promise.resolve({ data: [idea], nextCursor: null });
      },
    });
    expect(view.getByText('Ideas could not be loaded')).toBeTruthy();
    await person().click(
      within(must(document.querySelector('main'))).getByRole('button', { name: 'Retry' }),
    );
    await settle();
    expect(rowOf(idea)).toBeTruthy();
    await leave({ view });
  });
});

describe('Show more', () => {
  test('a list with more pages offers it, says it is loading, counts no group short, and is whole at the last page', async () => {
    const first = anIdea({ title: 'Birinci sayfa' });
    const second = anIdea({ title: 'İkinci sayfa' });
    let release: (page: IdeaPage) => void = () => undefined;
    const { view } = await openIdeas([first], {
      ideas: (_workspace, query) =>
        query.cursor === undefined
          ? Promise.resolve({ data: [first], nextCursor: 'c1' })
          : new Promise<IdeaPage>((resolve) => {
              release = resolve;
            }),
    });
    expect(view.getByRole('heading', { name: /^New/ }).textContent).toBe('New');
    await person().click(view.getByRole('button', { name: 'Show more ideas' }));
    await settle();
    // Unavailable, and still where the focus was (D-380).
    expect(
      view.getByRole('button', { name: 'Loading more ideas' }).getAttribute('aria-disabled'),
    ).toBe('true');
    await act(async () => {
      release({ data: [second], nextCursor: null });
      await Promise.resolve();
    });
    await settle();
    expect(rowOf(second)).toBeTruthy();
    expect(view.queryByRole('button', { name: /more ideas/ })).toBeNull();
    expect(view.getByRole('heading', { name: /^New/ }).textContent).toContain('2');
    await leave({ view });
  });
});

describe('the keys among the rows', () => {
  test('the arrows, Home and End move the focus from row to row, and the row Tab reaches follows it', async () => {
    const [a, b, c] = [anIdea({ title: 'A' }), anIdea({ title: 'B' }), anIdea({ title: 'C' })];
    const { view } = await openIdeas([a, b, c]);
    expect(rowOf(a).tabIndex).toBe(0);
    expect(rowOf(b).tabIndex).toBe(-1);
    focusRow(a);
    fireEvent.keyDown(rowOf(a), { key: 'ArrowDown', shiftKey: true });
    expectFocusOn(rowOf(a));
    fireEvent.keyDown(rowOf(a), { key: 'ArrowDown' });
    expectFocusOn(rowOf(b));
    expect(rowOf(b).tabIndex).toBe(0);
    expect(rowOf(a).tabIndex).toBe(-1);
    fireEvent.keyDown(rowOf(b), { key: 'End' });
    expectFocusOn(rowOf(c));
    fireEvent.keyDown(rowOf(c), { key: 'ArrowUp' });
    expectFocusOn(rowOf(b));
    fireEvent.keyDown(rowOf(b), { key: 'Home' });
    expectFocusOn(rowOf(a));
    fireEvent.keyDown(rowOf(a), { key: 'ArrowUp' });
    expectFocusOn(rowOf(a));
    fireEvent.keyDown(rowOf(a), { key: 'x' });
    expectFocusOn(rowOf(a));
    await leave({ view });
  });

  test('a digit on a scored idea’s row is a step of its score, saved at once', async () => {
    const idea = anIdea({ title: 'Puanlı', state: { status: 'evaluating' }, score: SCORED });
    const { view, sent } = await openIdeas([idea]);
    focusRow(idea);
    await press('6');
    expect(sent.scores).toEqual([{ impact: 1, effort: 3, confidence: 3 }]);
    expect(addressOf(view)).not.toContain('idea=0');
    await leave({ view });
  });

  test('a digit on an idea not yet scored opens its panel with the step chosen, for the other two', async () => {
    const idea = anIdea({ title: 'Puansız' });
    const { view, sent } = await openIdeas([idea]);
    focusRow(idea);
    await press('3');
    expect(addressOf(view)).toContain(idea.id);
    const impact = must(
      document.querySelector('[data-idea-panel] [role="group"][aria-label="Impact"]'),
    );
    expect(impact.querySelector('[aria-pressed="true"]')?.textContent).toBe('Large');
    expect(sent.scores).toEqual([]);
    await press('0');
    expect(sent.scores).toEqual([]);
    await leave({ view });
  });

  test('a click on a step of a scored idea scores it again', async () => {
    const idea = anIdea({ state: { status: 'evaluating' }, score: SCORED });
    const { view, sent } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    const impact = must(
      document.querySelector('[data-idea-panel] [role="group"][aria-label="Impact"]'),
    );
    fireEvent.click(within(impact as HTMLElement).getByRole('button', { name: /Large/ }));
    await settle();
    expect(sent.scores).toEqual([{ impact: 3, effort: 2, confidence: 3 }]);
    await leave({ view });
  });

  test('Y, S, H, J and K do nothing while no idea is open', async () => {
    const { view } = await openIdeas([anIdea()]);
    for (const key of ['y', 's', 'h', 'j', 'k']) await press(key);
    expect(document.querySelector('[data-idea-panel]')).toBeNull();
    expect(view.queryByRole('dialog', { name: /idea|bug/i })).toBeNull();
    await leave({ view });
  });
});

describe('where the focus goes', () => {
  test('an idea opened from an address that this tab does not list gives the focus to the first row on Escape', async () => {
    const listed = anIdea({ title: 'Listelenen' });
    const elsewhere = aDecidedIdea('do', { title: 'Başka sekmede' });
    const { view } = await openIdeas([listed, elsewhere], {}, `?idea=${elsewhere.id}`);
    fireEvent.keyDown(must(document.querySelector('[data-idea-panel]')), { key: 'Escape' });
    await settle();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expectFocusOn(rowOf(listed));
    await leave({ view });
  });

  test('a decision made in Awaiting closes the panel and moves on to the neighbouring row; Undo brings the idea back with the focus', async () => {
    const first = anIdea({ title: 'Karar verilecek' });
    const second = anIdea({ title: 'Komşu' });
    const { view, sent } = await openIdeas([first, second], {}, `?idea=${first.id}`);
    await press('h');
    fireEvent.change(reasonOf(), { target: { value: 'Gerek yok' } });
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(document.querySelector('[data-idea-panel]')).toBeNull();
    expectFocusOn(rowOf(second));
    await person().click(view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.undone).toHaveLength(1);
    expectFocusOn(rowOf(first));
    await leave({ view });
  });

  test('a decision changed in Decisions leaves the panel open, the idea in its tab', async () => {
    const idea = aDecidedIdea('no', { title: 'Kalan' });
    const { view } = await openIdeas([idea], {}, `?tab=decided&idea=${idea.id}`);
    await person().click(view.getByRole('button', { name: 'Change decision' }));
    fireEvent.change(reasonOf(), { target: { value: 'Yeniden düşündük' } });
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(addressOf(view)).toContain(idea.id);
    expect(document.querySelector('[data-idea-panel]')).not.toBeNull();
    await leave({ view });
  });

  test('an idea opened is marked seen, and a mark the server refuses is passed by without a word', async () => {
    const idea = anIdea();
    const seen: string[] = [];
    const { view } = await openIdeas(
      [idea],
      {
        markIdeaSeen: (_workspace, ideaId) => {
          seen.push(ideaId);
          return Promise.reject(new ApiError(500, 'INTERNAL', 'No.'));
        },
      },
      `?idea=${idea.id}`,
    );
    expect(seen).toEqual([idea.id]);
    expect(document.querySelectorAll('[aria-live="polite"] > div')).toHaveLength(0);
    await leave({ view });
  });
});
