/**
 * The review session through the real frame over an API the test writes (D-450 §5, D-452): the queue's order, the card's keys,
 * a decision saved by ↵ and the next idea shown, a decision changed on the way back sent over the one it changes (the server
 * writes "changed the decision" for it), Esc's two steps, the summary's counts and its way to the Yap decisions, and a member
 * who scores and skips but never decides.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { DecideIdeaRequest, IdeaChange, IdeaDecision } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { openIdeas as open, press } from '../testing/idea-screen-world';
import { anIdea } from '../testing/idea-world';
import { IDS } from '../../../testing/fixtures';
import { MEMBERS, clearToasts, must, settle } from '../testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
});

const sessionOf = (): HTMLElement =>
  must(document.querySelector<HTMLElement>('[data-idea-review]'));
const titleOf = (): string => must(sessionOf().querySelector('h2')).textContent;
const reasonOf = (): HTMLTextAreaElement =>
  must(sessionOf().querySelector<HTMLTextAreaElement>('textarea'));

const bug = (
  title: string,
  severity: 'critical' | 'high' | 'low',
  createdAt: string,
): ReturnType<typeof anIdea> =>
  anIdea({
    title,
    createdAt,
    detail: { kind: 'bug', severity, environment: null, steps: null, expected: null, actual: null },
  });

/** A decision as the server answers it: the value asked, under an event of its own. */
const decided = (request: DecideIdeaRequest, eventId: string): IdeaDecision => {
  const base = { eventId, decidedBy: null, decidedAt: '2026-12-20T10:00:00.000Z' };
  if (request.value === 'do') return { value: 'do', reason: request.reason ?? null, ...base };
  if (request.value === 'later')
    return { value: 'later', reason: request.reason, revisitOn: '2027-01-03', ...base };
  return { value: 'no', reason: request.reason, ...base };
};

describe('the review session', () => {
  test('critical first; J skips, digits score, Y and ↵ decide and move on; the summary leads to the Yap decisions', async () => {
    const old = anIdea({ title: 'Proje şablonu', createdAt: '2026-12-01T09:00:00.000Z' });
    const critical = bug('Mesaj iki kez görünüyor', 'critical', '2026-12-15T09:00:00.000Z');
    const low = bug('Simge kayık', 'low', '2026-12-10T09:00:00.000Z');
    const { view, sent } = await open([old, low, critical], {}, '?review=1');
    expect(titleOf()).toBe('Mesaj iki kez görünüyor');
    expectFocusOn(must(sessionOf().querySelector('h2')));
    await press('j');
    expect(titleOf()).toBe('Proje şablonu');
    await press('3');
    await press('5');
    await press('8');
    expect(sent.scores).toEqual([{ impact: 3, effort: 2, confidence: 2 }]);
    await press('y');
    const reason = reasonOf();
    expectFocusOn(reason);
    fireEvent.change(reason, { target: { value: 'Ekip bunu sık soruyor' } });
    // ⇧↵ is a new line, never a save.
    fireEvent.keyDown(reason, { key: 'Enter', shiftKey: true });
    await settle();
    expect(sent.decisions).toEqual([]);
    fireEvent.keyDown(reason, { key: 'Enter' });
    await settle();
    expect(sent.decisions).toEqual([
      { value: 'do', reason: 'Ekip bunu sık soruyor', basedOn: null },
    ]);
    expect(titleOf()).toBe('Simge kayık');
    await press('j');
    // Past the last idea: the summary, its heading taking the focus.
    expect(titleOf()).toBe('2 ideas still await a decision');
    expectFocusOn(must(sessionOf().querySelector('h2')));
    expect(view.getByText(/^You looked at 3 ideas\. You skipped 2; they still await/)).toBeTruthy();
    const counts = must(view.getByLabelText('Decisions in this review'));
    expect(
      [...counts.querySelectorAll('div')].map((each) => [
        each.querySelector('dt')?.textContent,
        each.querySelector('dd')?.textContent,
      ]),
    ).toEqual([
      ['Do', '1'],
      ['Later', '0'],
      ['No', '0'],
      ['Skipped', '2'],
    ]);
    fireEvent.click(view.getByRole('button', { name: 'Go to Do decisions (1)' }));
    await settle();
    expect(document.querySelector('[data-idea-review]')).toBeNull();
    expect(view.getByRole('link', { name: 'Decisions' }).getAttribute('aria-current')).toBe('page');
    // The session gave the focus back to what opened it.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expectFocusOn(view.getByRole('button', { name: 'Review' }));
    view.unmount();
  });

  test('a decision changed on the way back (K) is sent over the one it changes', async () => {
    const first = anIdea({ title: 'Karanlık tema', createdAt: '2026-12-01T09:00:00.000Z' });
    const second = anIdea({ title: 'CSV dışa aktar', createdAt: '2026-12-02T09:00:00.000Z' });
    let events = 0;
    // The server keeps what it decided: an idea read again is read as it now stands.
    const held = new Map([first, second].map((idea) => [idea.id, idea]));
    const { view, sent } = await open(
      [first, second],
      {
        idea: (_workspace, ideaId) =>
          Promise.resolve({ idea: must(held.get(ideaId)), notes: [], events: [] }),
        decideIdea: (_workspace, ideaId, request) => {
          sent.decisions.push(request);
          events += 1;
          const eventId = `0190a000-0000-7000-8000-0000000ee${String(events).padStart(3, '0')}`;
          const idea = must(held.get(ideaId));
          const change: IdeaChange = {
            idea: { ...idea, state: { status: 'decided', decision: decided(request, eventId) } },
            eventId,
          };
          held.set(ideaId, change.idea);
          return Promise.resolve(change);
        },
      },
      '?review=1',
    );
    await press('y');
    fireEvent.keyDown(reasonOf(), { key: 'Enter' });
    await settle();
    expect(titleOf()).toBe('CSV dışa aktar');
    await press('k');
    expect(titleOf()).toBe('Karanlık tema');
    // Its decision is there, to change: S opens the reason, which a change needs.
    expect(view.getByRole('button', { name: 'Change decision' })).toBeTruthy();
    await press('s');
    fireEvent.change(reasonOf(), { target: { value: 'Önce telefon' } });
    fireEvent.keyDown(reasonOf(), { key: 'Enter' });
    await settle();
    expect(sent.decisions).toEqual([
      { value: 'do', basedOn: null },
      {
        value: 'later',
        reason: 'Önce telefon',
        revisitIn: '1m',
        basedOn: '0190a000-0000-7000-8000-0000000ee001',
      },
    ]);
    // Counted once, as the new decision; the idea on the card when it ends was looked at, and left waiting.
    expect(titleOf()).toBe('CSV dışa aktar');
    await press('Escape');
    expect(view.getByText(/^You looked at 2 ideas\. You skipped 1;/)).toBeTruthy();
    view.unmount();
  });

  test('Esc drops the open decision first, then ends the session; Esc on the summary closes it', async () => {
    const idea = anIdea({ title: 'Takvim haftası' });
    const { view, sent } = await open([idea], {}, '?review=1');
    await press('h');
    expect(reasonOf()).toBeTruthy();
    fireEvent.keyDown(reasonOf(), { key: 'Escape' });
    await settle();
    expect(sessionOf().querySelector('textarea')).toBeNull();
    expect(titleOf()).toBe('Takvim haftası');
    await press('Escape');
    expect(titleOf()).toBe('1 idea still awaits a decision');
    // No Yap: no way to the Yap decisions.
    expect(view.queryByRole('button', { name: /^Go to Do decisions/ })).toBeNull();
    await press('Escape');
    expect(document.querySelector('[data-idea-review]')).toBeNull();
    expect(sent.decisions).toEqual([]);
    view.unmount();
  });

  test('a member scores and skips, and is told who decides; Y does nothing', async () => {
    const idea = anIdea({ title: 'Etiket rengi' });
    const { view, sent } = await open([idea], {}, '?review=1', { viewer: 'member' });
    expect(view.getByText('Owners and admins decide; you can score and move on')).toBeTruthy();
    await press('y');
    expect(sessionOf().querySelector('textarea')).toBeNull();
    await press('1');
    await press('4');
    await press('7');
    expect(sent.scores).toEqual([{ impact: 1, effort: 1, confidence: 1 }]);
    await press('ArrowRight');
    expect(titleOf()).toBe('1 idea still awaits a decision');
    expect(sent.decisions).toEqual([]);
    // Their summary counts only what they left: they decide nothing.
    const counts = view.getByLabelText('Decisions in this review');
    expect([...counts.querySelectorAll('dt')].map((each) => each.textContent)).toEqual(['Skipped']);
    view.unmount();
  });

  test('a later page that fails stops the reading and says so; its retry reads on and the session opens', async () => {
    const first = anIdea({ number: 1, title: 'Sayfa bir' });
    const second = anIdea({ number: 2, title: 'Sayfa iki' });
    const asked: (string | undefined)[] = [];
    let down = true;
    const { view } = await open(
      [],
      {
        ideas: (_workspace, query) => {
          asked.push(query.cursor);
          if (query.cursor === undefined)
            return Promise.resolve({ data: [first], nextCursor: 'page-2' });
          if (down) return Promise.reject(new Error('the second page is down'));
          return Promise.resolve({ data: [second], nextCursor: null });
        },
      },
      '?review=1',
    );
    expect(view.getByText('The ideas awaiting a decision could not be loaded')).toBeTruthy();
    const tries = asked.length;
    await settle();
    expect(asked).toHaveLength(tries);
    down = false;
    fireEvent.click(
      must(
        [...sessionOf().querySelectorAll('button')].find((each) => each.textContent === 'Retry'),
      ),
    );
    await settle();
    expect(titleOf()).toBe('Sayfa bir');
    expect(sessionOf().textContent).toContain('1 / 2');
    view.unmount();
  });

  test('a bug’s card shows its note, steps and environment, its author by name, and that it came back from Later', async () => {
    const bug = anIdea({
      title: 'Ek yüklerken sayfa donuyor',
      note: 'Yalnız büyük dosyalarda.',
      authorId: IDS.alice,
      returnedAt: '2026-12-20T09:00:00.000Z',
      detail: {
        kind: 'bug',
        severity: 'critical',
        steps: ['20 MB üstü bir PDF seç', 'Yükle'],
        environment: 'Firefox 146',
        expected: null,
        actual: null,
      },
    });
    const { view } = await open(
      [bug],
      { members: () => Promise.resolve([...MEMBERS]) },
      '?review=1',
    );
    const card = sessionOf();
    expect(card.textContent).toContain('Yalnız büyük dosyalarda.');
    expect([...card.querySelectorAll('ol li')].map((step) => step.textContent)).toEqual([
      '20 MB üstü bir PDF seç',
      'Yükle',
    ]);
    expect(card.textContent).toContain('EnvironmentFirefox 146');
    expect(card.textContent).toContain('Ayşe Yılmaz');
    expect(card.textContent).toContain('Back from Later');
    view.unmount();
  });

  test('Undo on a decision’s toast takes it out of the summary’s count: the idea awaits again', async () => {
    const ideas = ['Birinci', 'İkinci', 'Üçüncü'].map((title, index) =>
      anIdea({ number: index + 1, title }),
    );
    const { view, sent } = await open(ideas, {}, '?review=1');
    const toasts = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[data-work-toasts] > div'),
    ];
    const decideDo = async (): Promise<void> => {
      await press('y');
      fireEvent.keyDown(reasonOf(), { key: 'Enter' });
      await settle();
    };
    await decideDo();
    expect(titleOf()).toBe('İkinci');
    // Escape on a toast closes it alone: the session goes on under it.
    fireEvent.keyDown(must(toasts().at(-1)), { key: 'Escape' });
    await settle();
    expect(titleOf()).toBe('İkinci');
    await decideDo();
    expect(titleOf()).toBe('Üçüncü');
    fireEvent.click(view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body);
    await settle();
    expect(sent.undone).toHaveLength(1);
    await press('Escape');
    // Birinci decided; İkinci undone, awaiting again; Üçüncü left on the card.
    expect(titleOf()).toBe('2 ideas still await a decision');
    view.unmount();
  });

  test('→ skips and ← goes back; past thirty ideas the progress is one bar', async () => {
    const ideas = Array.from({ length: 31 }, (_, index) =>
      anIdea({ number: index + 1, title: `Fikir ${String(index + 1)}` }),
    );
    const { view } = await open(ideas, {}, '?review=1');
    expect(sessionOf().textContent).toContain('1 / 31');
    await press('ArrowRight');
    expect(titleOf()).toBe('Fikir 2');
    await press('ArrowLeft');
    expect(titleOf()).toBe('Fikir 1');
    // One bar of what was seen and what is left, not thirty-one segments.
    expect(sessionOf().querySelectorAll('[style*="flex-grow"]')).toHaveLength(2);
    view.unmount();
  });

  test('with nothing awaiting a decision the session says so at once', async () => {
    const { view } = await open([], {}, '?review=1');
    expect(titleOf()).toBe('No idea awaits a decision');
    view.unmount();
  });
});
