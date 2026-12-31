/**
 * An idea's panel in Fikirler (D-451): what it says of the idea (who wrote it, a bug's details, its score, the decision made, its
 * notes and history, a person erased or nobody at all), what an owner or an admin does in its decision bar (Do, Later, No, change
 * it, reconsider a Later, Undo) and what a member, who only reads the decision, is not offered; Vote and Follow put back when
 * refused, a note is added or kept, J and K walk on, and on a phone the panel is a dialog.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { IdeaChange, IdeaEvent, IdeaNote } from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { onPhone, openIdeas, panelOf, press, reasonOf } from '../testing/idea-screen-world';
import { aDecidedIdea, aDecision, anIdea, aReferencedWork, resolving } from '../testing/idea-world';
import { clearToasts, id, leave, MEMBERS, must, settle } from '../testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
});

const AYSE = must(MEMBERS[0]).user;
const withMembers: Partial<Api> = { members: () => Promise.resolve([...MEMBERS]) };
const GONE = '0199155c-aaaa-7b7f-8c11-2a4d3f9e1b99';

const click = async (element: Element): Promise<void> => {
  fireEvent.click(element);
  await settle();
};

const button = (name: string | RegExp): HTMLElement =>
  within(panelOf()).getByRole('button', { name });

const toastText = (): string =>
  [...document.querySelectorAll('[aria-live="polite"] > div')]
    .map((toast) => toast.textContent)
    .join('|');

const changeTo = (idea: ReturnType<typeof anIdea>, value: 'do' | 'no' | 'later'): IdeaChange => ({
  idea: { ...idea, state: { status: 'decided', decision: aDecision(value) } },
  eventId: '0190a000-0000-7000-8000-00000000e777',
});

describe('what the panel says of an idea', () => {
  test('its author and source, a bug’s details, its score and who gave it, then the notes and the history', async () => {
    const note: IdeaNote = {
      id: id(1),
      ideaId: id(2),
      authorId: AYSE.id,
      body: 'İlk not',
      createdAt: '2026-12-19T09:00:00.000Z',
      editedAt: null,
    };
    const idea = anIdea({
      title: 'Gönder düğmesi çalışmıyor',
      note: 'Hiçbir şey olmuyor',
      authorId: AYSE.id,
      origin: { source: 'chat', messageId: id(3) },
      detail: {
        kind: 'bug',
        severity: 'high',
        environment: 'Firefox 140',
        steps: ['Yaz', 'Bas'],
        expected: null,
        actual: null,
      },
      score: {
        impact: 3,
        effort: 1,
        confidence: 3,
        scoredBy: AYSE.id,
        scoredAt: '2026-12-19T10:00:00.000Z',
      },
      voteCount: 1,
      noteCount: 2,
    });
    const events: IdeaEvent[] = [
      { kind: 'captured', actorId: AYSE.id, reason: null },
      { kind: 'edited', actorId: GONE, reason: null },
      { kind: 'decided', actorId: null, reason: 'Kendiliğinden' },
    ].map((each, at) => ({
      ...each,
      id: id(10 + at),
      occurredAt: `2026-12-19T1${String(at)}:00:00.000Z`,
      from: null,
      to: null,
      otherIdeaId: null,
      workItemId: null,
    })) as IdeaEvent[];
    const { view } = await openIdeas(
      [idea],
      {
        ...withMembers,
        idea: () =>
          Promise.resolve({
            idea,
            notes: [note, { ...note, id: id(4), authorId: null, body: 'Silinen kişinin notu' }],
            events,
          }),
      },
      `?idea=${idea.id}`,
    );
    const panel = within(panelOf());
    expect(panel.getByRole('heading', { name: 'Gönder düğmesi çalışmıyor' })).toBeTruthy();
    expect(panel.getByText('Hiçbir şey olmuyor')).toBeTruthy();
    expect(panel.getByText('Firefox 140')).toBeTruthy();
    const steps = panel.getAllByRole('listitem').map((each) => each.textContent);
    expect(steps).toContain('Yaz');
    expect(steps).toContain('Bas');
    expect(panel.getByText('Chat')).toBeTruthy();
    expect(panel.getByText('scored by Ayşe Yılmaz')).toBeTruthy();
    expect(panel.getByText('9.0')).toBeTruthy();
    // Notes: the person who left is a deleted user.
    expect(panel.getByText('İlk not')).toBeTruthy();
    expect(panel.getByText('Silinen kişinin notu')).toBeTruthy();
    expect(panel.getByText('Deleted user')).toBeTruthy();
    expect(panel.getByRole('tab', { name: /Notes/ }).textContent).toContain('2');
    // History: newest first; nobody is Purlay, a person who left is a deleted user.
    await click(panel.getByRole('tab', { name: 'History' }));
    const lines = panel.getAllByRole('listitem').map((each) => each.textContent);
    expect(lines.findIndex((line) => line.includes('Purlay decided'))).toBeLessThan(
      lines.findIndex((line) => line.includes('Deleted user edited it')),
    );
    expect(lines.findIndex((line) => line.includes('Deleted user edited it'))).toBeLessThan(
      lines.findIndex((line) => line.includes('Ayşe Yılmaz wrote it down')),
    );
    expect(panel.getByText('Kendiliğinden')).toBeTruthy();
    await leave({ view });
  });

  test('the arrows move between the Notes and History tabs, the focus with them', async () => {
    const idea = anIdea();
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    const notes = within(panelOf()).getByRole('tab', { name: /Notes/ });
    act(() => {
      notes.focus();
    });
    fireEvent.keyDown(notes, { key: 'ArrowRight' });
    const history = within(panelOf()).getByRole('tab', { name: 'History' });
    expect(history.getAttribute('aria-selected')).toBe('true');
    expectFocusOn(history);
    fireEvent.keyDown(history, { key: 'ArrowLeft' });
    expect(
      within(panelOf()).getByRole('tab', { name: /Notes/ }).getAttribute('aria-selected'),
    ).toBe('true');
    await leave({ view });
  });

  test('a merged idea has no evaluation and no decision bar, and says it was merged', async () => {
    const idea = anIdea({ state: { status: 'merged', mergedIntoId: id(5) }, title: 'Birleşen' });
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    const panel = within(panelOf());
    expect(panel.queryByText('Evaluation')).toBeNull();
    expect(panel.queryByRole('group', { name: 'Decision' })).toBeNull();
    expect(panel.getByRole('list', { name: /Stage: Merged/ })).toBeTruthy();
    await leave({ view });
  });

  test('the stage trail says the current stage whole and gives every step its full name as a title; the other steps are the ones that shorten', async () => {
    const idea = anIdea({ state: { status: 'evaluating' }, title: 'Değerlendirilen' });
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    const steps = within(
      within(panelOf()).getByRole('list', { name: /Stage: Evaluating/ }),
    ).getAllByRole('listitem');
    const labels = steps.map((step) => step.lastElementChild as HTMLElement);
    expect(labels.map((label) => label.getAttribute('title'))).toEqual(
      labels.map((label) => label.textContent),
    );
    const current = must(steps.find((step) => step.getAttribute('aria-current') === 'step'));
    const currentLabel = current.lastElementChild as HTMLElement;
    expect(currentLabel.textContent).toBe('Evaluating');
    // Its column keeps the width of its name (it does not shrink), and its name is not cut with an ellipsis.
    expect(current.className).toContain('min-w-max');
    expect(currentLabel.className).not.toContain('truncate');
    for (const step of steps.filter((other) => other !== current)) {
      expect((step.lastElementChild as HTMLElement).className).toContain('truncate');
    }
    await leave({ view });
  });

  test('an idea the server cannot read says so and reads again on Retry; while it reads the panel says it is loading', async () => {
    let reads = 0;
    const { view } = await openIdeas(
      [anIdea()],
      {
        idea: () => {
          reads += 1;
          return Promise.reject(new ApiError(500, 'INTERNAL', 'No.'));
        },
      },
      `?idea=${GONE}`,
    );
    expect(within(panelOf()).getByText('The idea could not be loaded')).toBeTruthy();
    const before = reads;
    await click(within(panelOf()).getByRole('button', { name: 'Retry' }));
    expect(reads).toBeGreaterThan(before);
    await leave({ view });
    const pending = await openIdeas(
      [anIdea()],
      { idea: () => new Promise(() => undefined) },
      `?idea=${GONE}`,
    );
    expect(within(panelOf()).getByText('Loading the idea')).toBeTruthy();
    await leave(pending);
  });
});

describe('the work an idea became', () => {
  const WORK = aReferencedWork();
  const SUB = '0190a000-0000-7000-8000-00000000a014';
  const converted = (itemId: string | null): IdeaEvent => ({
    id: id(30),
    kind: 'converted',
    occurredAt: '2026-12-19T11:00:00.000Z',
    actorId: AYSE.id,
    from: 'do',
    to: 'epic',
    reason: null,
    otherIdeaId: null,
    workItemId: itemId,
  });

  test('the panel links its own work by key and says how many sub-items it has; its History line links it too', async () => {
    const idea = aDecidedIdea('do', {
      works: [
        { itemId: WORK.id, state: 'open', started: true, finishedAt: null },
        { itemId: SUB, state: 'open', started: false, finishedAt: null },
        { itemId: id(15), state: 'open', started: false, finishedAt: null },
      ],
    });
    const { view } = await openIdeas(
      [idea],
      {
        ...withMembers,
        referencedItems: resolving(WORK),
        idea: () => Promise.resolve({ idea, notes: [], events: [converted(WORK.id)] }),
      },
      `?idea=${idea.id}`,
    );
    const panel = within(panelOf());
    const work = panel.getByRole('region', { name: 'Work' });
    const link = within(work).getByRole('link', { name: /^KDK-13, Şube açılışı/ });
    expect(link.getAttribute('href')).toContain(WORK.id);
    expect(work.textContent).toContain('and 2 sub-items');
    // A sub-item is the epic's, never linked from the idea beside it.
    expect(within(work).getAllByRole('link')).toHaveLength(1);
    await click(panel.getByRole('tab', { name: 'History' }));
    const line = must(
      panel
        .getAllByRole('listitem')
        .find((each) => each.textContent.includes('turned it into work')),
    );
    expect(
      within(line)
        .getByRole('link', { name: /^KDK-13/ })
        .getAttribute('href'),
    ).toContain(WORK.id);
    await leave({ view });
  });

  test('work the reader may not see is said unavailable, not linked; an idea with no work has no Work section', async () => {
    const idea = aDecidedIdea('do', {
      works: [{ itemId: WORK.id, state: 'open', started: false, finishedAt: null }],
    });
    const plain = anIdea();
    const { view } = await openIdeas(
      [idea, plain],
      { ...withMembers, referencedItems: resolving() },
      `?idea=${idea.id}`,
    );
    const work = within(panelOf()).getByRole('region', { name: 'Work' });
    expect(within(work).queryByRole('link')).toBeNull();
    expect(work.textContent).toContain('Unavailable');
    await leave({ view });
    const { view: other } = await openIdeas([plain], withMembers, `?idea=${plain.id}`);
    expect(within(panelOf()).queryByRole('region', { name: 'Work' })).toBeNull();
    await leave({ view: other });
  });
});

describe('the decision a person with the right makes', () => {
  test('Do needs no reason, and says it in a toast', async () => {
    const idea = anIdea({ title: 'Yap' });
    const { view, sent } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await press('y');
    expect(within(panelOf()).getByRole('button', { name: 'Do' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.keyDown(reasonOf(), { key: 'Enter', ctrlKey: true });
    await settle();
    expect(sent.decisions).toEqual([{ value: 'do', basedOn: null }]);
    expect(toastText()).toContain('Decision on');
    await leave({ view });
  });

  test('Later asks for a reason and the day it comes back: the choice is sent with both', async () => {
    const idea = anIdea({ title: 'Sonra' });
    const { view, sent } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await press('s');
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(
      within(panelOf()).getByText('Write a reason: it is kept and the author is told'),
    ).toBeTruthy();
    expect(sent.decisions).toEqual([]);
    expectFocusOn(reasonOf());
    await click(within(panelOf()).getByRole('button', { name: /3 months/ }));
    fireEvent.change(reasonOf(), { target: { value: '  Bütçe bekleniyor  ' } });
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(sent.decisions).toEqual([
      { value: 'later', reason: 'Bütçe bekleniyor', revisitIn: '3m', basedOn: null },
    ]);
    await leave({ view });
  });

  test('a reason past its limit is said as it is typed and is not sent', async () => {
    const idea = anIdea();
    const { view, sent } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await press('h');
    fireEvent.change(reasonOf(), { target: { value: 'x'.repeat(501) } });
    expect(within(panelOf()).getByText('At most 500 characters')).toBeTruthy();
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(sent.decisions).toEqual([]);
    expectFocusOn(reasonOf());
    await leave({ view });
  });

  test('Escape folds the form away and gives the focus back to its choice, the next Escape closes the panel onto its row', async () => {
    const idea = anIdea({ title: 'Escape' });
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await press('h');
    fireEvent.keyDown(reasonOf(), { key: 'Escape' });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(panelOf().querySelector('textarea[id$="-reason"]')).toBeNull();
    expectFocusOn(within(panelOf()).getByRole('button', { name: 'No' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await settle();
    expect(document.querySelector('[data-idea-panel]')).toBeNull();
    expectFocusOn(document.querySelector(`[data-idea-row="${idea.id}"]`));
    await leave({ view });
  });

  test('Cancel lets go of what was written; Escape keeps it for the idea’s next choice, and a choice pressed again folds the form away', async () => {
    const idea = anIdea();
    const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
    await press('h');
    fireEvent.change(reasonOf(), { target: { value: 'Sonra bakarız' } });
    fireEvent.keyDown(reasonOf(), { key: 'Escape' });
    await settle();
    expect(panelOf().querySelector('textarea[id$="-reason"]')).toBeNull();
    await click(button('No'));
    expect(reasonOf().value).toBe('Sonra bakarız');
    await click(button('Cancel'));
    expect(panelOf().querySelector('textarea[id$="-reason"]')).toBeNull();
    await click(button('No'));
    expect(reasonOf().value).toBe('');
    await click(button('No'));
    expect(panelOf().querySelector('textarea[id$="-reason"]')).toBeNull();
    await leave({ view });
  });

  test('a change of a decision needs a reason and names the decision it changes (basedOn)', async () => {
    const idea = aDecidedIdea('no', { title: 'Değişen karar' });
    const decided = idea.state.status === 'decided' ? idea.state.decision : null;
    const { view, sent } = await openIdeas([idea], {}, `?tab=decided&idea=${idea.id}`);
    await click(button('Change decision'));
    await click(button('Do'));
    await click(button('Save decision'));
    expect(
      within(panelOf()).getByText('Write a reason: it is kept and the author is told'),
    ).toBeTruthy();
    expect(sent.decisions).toEqual([]);
    fireEvent.change(reasonOf(), { target: { value: 'Fikir değişti' } });
    await click(button('Save decision'));
    expect(sent.decisions).toEqual([
      { value: 'do', reason: 'Fikir değişti', basedOn: must(decided).eventId },
    ]);
    await leave({ view });
  });

  test('the decision made is drawn with who, when, its reason and, for a Later, its day; a Later is reconsidered before it, with an Undo', async () => {
    const later = aDecidedIdea('later', { title: 'Sonraki' });
    const decision = later.state.status === 'decided' ? later.state.decision : null;
    const asked: string[] = [];
    const undone: string[] = [];
    const { view } = await openIdeas(
      [
        {
          ...later,
          state: { status: 'decided', decision: { ...must(decision), decidedBy: AYSE.id } },
        },
      ],
      {
        ...withMembers,
        reconsiderIdea: (_workspace, ideaId) => {
          asked.push(ideaId);
          return Promise.resolve(changeTo(later, 'do'));
        },
        undoIdea: (_workspace, _ideaId, eventId) => {
          undone.push(eventId);
          return Promise.resolve(later);
        },
      },
      `?tab=decided&idea=${later.id}`,
    );
    const panel = within(panelOf());
    expect(panel.getByText('Şimdilik değil')).toBeTruthy();
    expect(panel.getByText(/^Ayşe Yılmaz,/)).toBeTruthy();
    expect(panel.getByText(/^Back on .*19/)).toBeTruthy();
    expect(panel.getByText(/Back in Awaiting on/)).toBeTruthy();
    await click(panel.getByRole('button', { name: 'Reconsider now' }));
    expect(asked).toEqual([later.id]);
    expect(toastText()).toContain('is back in Awaiting');
    await click(view.getByRole('button', { name: 'Undo' }));
    expect(undone).toEqual(['0190a000-0000-7000-8000-00000000e777']);
    await leave({ view });
  });

  test('a Reconsider the server refuses says the decision was not saved', async () => {
    const later = aDecidedIdea('later');
    const { view } = await openIdeas(
      [later],
      { reconsiderIdea: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) },
      `?tab=decided&idea=${later.id}`,
    );
    await click(button('Reconsider now'));
    expect(toastText()).toContain('The decision was not saved');
    await leave({ view });
  });

  test('a Do or a No is drawn without a day, and a Do with no reason has no reason line', async () => {
    const done = aDecidedIdea('do', { title: 'Yapıldı' });
    const { view } = await openIdeas([done], {}, `?tab=decided&idea=${done.id}`);
    const panel = within(panelOf());
    expect(panel.queryByText(/Back on/)).toBeNull();
    expect(panel.queryByRole('button', { name: 'Reconsider now' })).toBeNull();
    expect(panel.getAllByText('Do').length).toBeGreaterThan(0);
    await leave({ view });
  });

  test('a server that says only deciders decide is said so, any other refusal says it was not saved, and an Undo too late says so', async () => {
    const idea = anIdea();
    const refusals = [
      new ApiError(403, 'IDEA_DECIDERS_ONLY', 'No.'),
      new ApiError(500, 'INTERNAL', 'No.'),
    ];
    const { view } = await openIdeas(
      [idea],
      { decideIdea: () => Promise.reject(refusals.shift() ?? new Error('none')) },
      `?idea=${idea.id}`,
    );
    for (const said of ['Only owners and admins decide', 'The decision was not saved']) {
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Neden' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      expect(toastText()).toContain(said);
      expect(document.querySelector('[role="alert"]')).not.toBeNull();
      await clearToasts();
    }
    await leave({ view });
    const late = await openIdeas(
      [idea],
      { undoIdea: () => Promise.reject(new ApiError(409, 'INTERNAL', 'Too late.')) },
      `?idea=${idea.id}`,
    );
    await press('y');
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    await click(late.view.getByRole('button', { name: 'Undo' }));
    expect(toastText()).toContain('The decision can no longer be undone');
    await leave(late);
  });
});

describe('a member', () => {
  test('reads the decision and is told who decides: no bar, and Y, S and H open nothing', async () => {
    const decided = aDecidedIdea('no', { title: 'Karar verilmiş' });
    const open = anIdea({ title: 'Bekleyen' });
    const { view } = await openIdeas([decided, open], {}, `?idea=${open.id}`, {
      viewer: 'member',
    });
    expect(within(panelOf()).getByText('Owners and admins decide')).toBeTruthy();
    expect(within(panelOf()).queryByRole('button', { name: 'Do' })).toBeNull();
    await press('y');
    expect(panelOf().querySelector('textarea[id$="-reason"]')).toBeNull();
    await leave({ view });
    const read = await openIdeas([decided], {}, `?tab=decided&idea=${decided.id}`, {
      viewer: 'member',
    });
    expect(within(panelOf()).getByText(/^No ·/)).toBeTruthy();
    expect(within(panelOf()).queryByRole('button', { name: 'Change decision' })).toBeNull();
    await leave(read);
  });

  test('may still write an idea down', async () => {
    const { view } = await openIdeas([anIdea()], {}, '', { viewer: 'member' });
    expect(view.getByRole('button', { name: 'New idea' })).toBeTruthy();
    await leave({ view });
  });
});

describe('a guest', () => {
  test('has no place: the address says so, nothing is read and nothing can be written', async () => {
    let reads = 0;
    const { view } = await openIdeas(
      [anIdea()],
      {
        ideas: () => {
          reads += 1;
          return Promise.resolve({ data: [], nextCursor: null });
        },
      },
      '',
      { viewer: 'guest' },
    );
    expect(view.getByText('Ideas are not open to guests')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'New idea' })).toBeNull();
    expect(reads).toBe(0);
    await leave({ view });
  });
});

describe('Vote, Follow and notes', () => {
  test('a vote is shown at once and taken back with the same control; Follow likewise', async () => {
    const idea = anIdea();
    const sent: string[] = [];
    const { view } = await openIdeas(
      [idea],
      {
        voteIdea: () => {
          sent.push('vote');
          return Promise.resolve();
        },
        unvoteIdea: () => {
          sent.push('unvote');
          return Promise.resolve();
        },
        followIdea: () => {
          sent.push('follow');
          return Promise.resolve();
        },
        unfollowIdea: () => {
          sent.push('unfollow');
          return Promise.resolve();
        },
      },
      `?idea=${idea.id}`,
    );
    const vote = button(/0 votes/);
    await click(vote);
    expect(vote.getAttribute('aria-pressed')).toBe('true');
    expect(vote.textContent).toContain('1 vote');
    await click(vote);
    expect(vote.getAttribute('aria-pressed')).toBe('false');
    const follow = button('Follow');
    await click(follow);
    expect(follow.textContent).toContain('Following');
    expect(follow.getAttribute('aria-pressed')).toBe('true');
    await click(follow);
    expect(follow.textContent).toBe('Follow');
    expect(sent).toEqual(['vote', 'unvote', 'follow', 'unfollow']);
    await leave({ view });
  });

  test('a Follow the server refuses is put back and said', async () => {
    const idea = anIdea();
    const { view } = await openIdeas(
      [idea],
      { followIdea: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) },
      `?idea=${idea.id}`,
    );
    const follow = button('Follow');
    await click(follow);
    expect(follow.getAttribute('aria-pressed')).toBe('false');
    expect(toastText()).toContain('Following was not changed');
    await leave({ view });
  });

  test('a note is added under its own id, trimmed, by the button or ⌘↵; an empty one is not sent', async () => {
    const idea = anIdea();
    const added: { id: string; body: string }[] = [];
    const { view } = await openIdeas(
      [idea],
      {
        addIdeaNote: (_workspace, ideaId, request) => {
          added.push(request);
          return Promise.resolve({
            id: request.id,
            ideaId,
            authorId: null,
            body: request.body,
            createdAt: '2026-12-20T09:00:00.000Z',
            editedAt: null,
          });
        },
      },
      `?idea=${idea.id}`,
    );
    const field = (): HTMLTextAreaElement =>
      within(panelOf()).getByRole<HTMLTextAreaElement>('textbox', { name: 'Add a note' });
    fireEvent.change(field(), { target: { value: '   ' } });
    await click(button('Add note'));
    expect(added).toEqual([]);
    fireEvent.change(field(), { target: { value: '  Birinci not  ' } });
    await click(button('Add note'));
    expect(added.map((each) => each.body)).toEqual(['Birinci not']);
    expect(field().value).toBe('');
    fireEvent.change(field(), { target: { value: 'İkinci not' } });
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true });
    await settle();
    expect(added.map((each) => each.body)).toEqual(['Birinci not', 'İkinci not']);
    expect(must(added[1]).id).not.toBe(must(added[0]).id);
    await leave({ view });
  });

  test('a note the server refuses is said and kept in the field', async () => {
    const idea = anIdea();
    const { view } = await openIdeas(
      [idea],
      { addIdeaNote: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) },
      `?idea=${idea.id}`,
    );
    const field = within(panelOf()).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Add a note',
    });
    fireEvent.change(field, { target: { value: 'Kaybolmasın' } });
    await click(button('Add note'));
    expect(toastText()).toContain('The note was not added');
    expect(field.value).toBe('Kaybolmasın');
    await leave({ view });
  });
});

describe('walking the list from the panel', () => {
  test('J and K, and the head’s arrows, step to the next and previous idea; past either end there is none', async () => {
    const [first, second, third] = [
      anIdea({ title: 'Bir' }),
      anIdea({ title: 'İki' }),
      anIdea({ title: 'Üç' }),
    ];
    const { view } = await openIdeas([first, second, third], {}, `?idea=${first.id}`);
    const previous = (): HTMLElement =>
      within(panelOf()).getByRole('button', { name: /Previous idea/ });
    const next = (): HTMLElement => within(panelOf()).getByRole('button', { name: /Next idea/ });
    const at = (): string | undefined => view.world.history.stack.at(-1);
    expect(previous().hasAttribute('disabled')).toBe(true);
    await click(next());
    expect(at()).toContain(second.id);
    await press('j');
    expect(at()).toContain(third.id);
    expect(next().hasAttribute('disabled')).toBe(true);
    await press('j');
    expect(at()).toContain(third.id);
    await click(previous());
    expect(at()).toContain(second.id);
    await press('k');
    expect(at()).toContain(first.id);
    await leave({ view });
  });

  test('the toasts stand over the panel’s foot, its decision bar left free, on a phone too, and go back down as it closes', async () => {
    const descriptors = [
      [HTMLElement.prototype, 'offsetParent'],
      [HTMLElement.prototype, 'offsetTop'],
      [Element.prototype, 'getBoundingClientRect'],
      [document.documentElement, 'clientHeight'],
    ] as const;
    const real = descriptors.map(
      ([target, name]) => [target, name, Object.getOwnPropertyDescriptor(target, name)] as const,
    );
    // The panel fills a phone's 844: its foot's top is 790 down it, 54 above the window's foot.
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement): Element | null {
        return this.closest('[data-idea-panel]');
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get: (): number => 790,
    });
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: (): DOMRect => DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 844 }),
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 844,
    });
    try {
      await onPhone(async () => {
        const idea = anIdea({ title: 'Telefon' });
        const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
        const toasts = must(document.querySelector<HTMLElement>('[data-work-toasts]'));
        const foot = (): string => toasts.style.getPropertyValue('--toasts-foot-narrow');
        expect(foot()).toBe('calc(var(--space-2) + 54px)');
        fireEvent.keyDown(panelOf(), { key: 'Escape' });
        await settle();
        expect(foot()).toBe('var(--space-6)');
        await leave({ view });
      });
    } finally {
      for (const [target, name, descriptor] of real)
        if (descriptor === undefined) Reflect.deleteProperty(target, name);
        else Object.defineProperty(target, name, descriptor);
    }
  });

  test('on a phone the panel is a dialog of its own, and Escape closes it', async () => {
    await onPhone(async () => {
      const idea = anIdea({ title: 'Telefon' });
      const { view } = await openIdeas([idea], {}, `?idea=${idea.id}`);
      expect(panelOf().getAttribute('role')).toBe('dialog');
      expect(panelOf().getAttribute('aria-modal')).toBe('true');
      fireEvent.keyDown(panelOf(), { key: 'Tab' });
      fireEvent.keyDown(panelOf(), { key: 'Escape' });
      await settle();
      expect(document.querySelector('[data-idea-panel]')).toBeNull();
      await leave({ view });
    });
  });
});
