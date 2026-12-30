/**
 * Fikirler through the real frame over an API the test writes (D-450, D-452): what a person's change does when the server
 * answers otherwise than hoped. A vote it refuses is put back; a decision's Undo sends the change's own event; a decision
 * somebody made meanwhile is read and said, with no Undo; digits in the open panel build its score, sent once; a note being
 * written stays with its idea when J and K walk on.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { ideaKey, type Idea, type IdeaChange, type MeResponse } from '@purlay/types';
import { claimFor, forgetPersonalData } from '../../../data/browser-storage';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { personLeft } from '../../../lib/page-person';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { holdingAnimations } from '../../../testing/moments';
import { endMoment, momentPlaying } from '../../../ui/moment';
import { meAs, openIdeas as open, panelOf, press, reasonOf } from '../testing/idea-screen-world';
import { aDecision, anIdea } from '../testing/idea-world';
import { clearToasts, must, settle } from '../testing/project-world';

installDom();

const draftKey = (ideaId: string): string => `purlay.decision.${meAs('owner').user.id}.${ideaId}`;

afterEach(async () => {
  await clearToasts();
});

describe('Fikirler, when the server answers otherwise', () => {
  test('a vote the server refuses is put back and said', async () => {
    const idea = anIdea({ title: 'Projeyi şablon olarak kaydet' });
    const { view } = await open(
      [idea],
      { voteIdea: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) },
      `?idea=${idea.id}`,
    );
    const vote = must(
      [...panelOf().querySelectorAll('button')].find((button) =>
        button.textContent.includes('0 votes'),
      ),
    );
    fireEvent.click(vote);
    await settle();
    expect(vote.getAttribute('aria-pressed')).toBe('false');
    expect(vote.textContent).toContain('0 votes');
    expect(await view.findByText('Your vote was not saved')).toBeTruthy();
    view.unmount();
  });

  test('a decision’s Undo sends the change’s own event', async () => {
    const idea = anIdea({ title: 'Mesajlara emoji ekle' });
    const { view, sent } = await open([idea], {}, `?idea=${idea.id}`);
    await press('h');
    const reason = reasonOf();
    expectFocusOn(reason);
    fireEvent.change(reason, { target: { value: 'Sohbette zaten var' } });
    fireEvent.keyDown(reason, { key: 'Enter', metaKey: true });
    await settle();
    expect(sent.decisions).toEqual([{ value: 'no', reason: 'Sohbette zaten var', basedOn: null }]);
    fireEvent.click(await view.findByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.undone).toEqual(['0190a000-0000-7000-8000-00000000e001']);
    view.unmount();
  });

  test('a decision somebody made meanwhile is read again and said, with no Undo', async () => {
    const idea = anIdea({ title: 'Takvimde hafta pazartesi başlasın' });
    let reads = 0;
    const { view } = await open(
      [idea],
      {
        decideIdea: () =>
          Promise.reject(new ApiError(409, 'IDEA_DECISION_CHANGED', 'Changed meanwhile.')),
        idea: () => {
          reads += 1;
          return Promise.resolve({ idea, notes: [], events: [] });
        },
      },
      `?idea=${idea.id}`,
    );
    const before = reads;
    await press('y');
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    expect(await view.findByText(/^Someone decided meanwhile/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(reads).toBeGreaterThan(before);
    view.unmount();
  });

  test('digits in the open panel build its score, sent once all three are chosen', async () => {
    const idea = anIdea({ title: 'CSV olarak dışa aktar' });
    const { view, sent } = await open([idea], {}, `?idea=${idea.id}`);
    await press('3');
    await press('4');
    expect(sent.scores).toEqual([]);
    const impact = must(panelOf().querySelector('[role="group"][aria-label="Impact"]'));
    expect(impact.querySelector('[aria-pressed="true"]')?.textContent).toBe('Large');
    await press('9');
    expect(sent.scores).toEqual([{ impact: 3, effort: 1, confidence: 3 }]);
    view.unmount();
  });

  test('a note being written stays with its idea when J and K walk on', async () => {
    const first = anIdea({ title: 'Birinci fikir' });
    const second = anIdea({ title: 'İkinci fikir' });
    const { view } = await open([first, second], {}, `?idea=${first.id}`);
    const note = (): HTMLTextAreaElement =>
      must(panelOf().querySelector<HTMLTextAreaElement>('textarea[placeholder="Add a note"]'));
    fireEvent.change(note(), { target: { value: 'Yarım kalan not' } });
    act(() => {
      must(panelOf().querySelector<HTMLElement>('h2')).focus();
    });
    await press('j');
    expect(view.world.history.stack.at(-1)).toContain(second.id);
    expect(note().value).toBe('');
    await press('k');
    expect(note().value).toBe('Yarım kalan not');
    view.unmount();
  });

  test('what is written while a note is being added stays, for a note of its own (#2483)', async () => {
    const idea = anIdea({ title: 'Karanlık tema' });
    const asked: { readonly id: string; readonly body: string }[] = [];
    let answer: () => void = () => undefined;
    const { view } = await open(
      [idea],
      {
        addIdeaNote: (_workspace, _idea, request) => {
          asked.push(request);
          return new Promise((resolve) => {
            answer = (): void => {
              resolve({
                ...request,
                ideaId: idea.id,
                authorId: null,
                createdAt: '2026-12-20T09:00:00.000Z',
                editedAt: null,
              });
            };
          });
        },
      },
      `?idea=${idea.id}`,
    );
    const note = (): HTMLTextAreaElement =>
      must(panelOf().querySelector<HTMLTextAreaElement>('textarea[placeholder="Add a note"]'));
    const add = async (): Promise<void> => {
      fireEvent.keyDown(note(), { key: 'Enter', metaKey: true });
      await settle();
    };
    fireEvent.change(note(), { target: { value: 'Birinci not' } });
    await add();
    fireEvent.change(note(), { target: { value: 'Birinci not, bir de ikincisi' } });
    answer();
    await settle();
    expect(note().value).toBe('Birinci not, bir de ikincisi');
    await add();
    expect(must(asked[1]).id).not.toBe(must(asked[0]).id);
    answer();
    await settle();
    expect(note().value).toBe('');
    view.unmount();
  });

  test('a score the server refuses puts its steps back, none left chosen unsaved', async () => {
    const idea = anIdea({ title: 'Karanlık temada grafikler' });
    const { view } = await open(
      [idea],
      { scoreIdea: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) },
      `?idea=${idea.id}`,
    );
    await press('3');
    await press('4');
    await press('7');
    expect(await view.findByText('The score was not saved')).toBeTruthy();
    expect(panelOf().querySelectorAll('[role="group"] [aria-pressed="true"]')).toHaveLength(0);
    view.unmount();
  });

  test('the last idea decided out of Awaiting gives the focus to New idea, never the body', async () => {
    const idea = anIdea({ title: 'Tek fikir' });
    let decided = false;
    const { view } = await open(
      [idea],
      {
        ideas: (_workspace, query) =>
          Promise.resolve({
            data: query.view === 'awaiting' && !decided ? [idea] : [],
            nextCursor: null,
          }),
        decideIdea: () => {
          decided = true;
          return Promise.resolve({
            idea: { ...idea, state: { status: 'decided', decision: aDecision('do') } },
            eventId: '0190a000-0000-7000-8000-00000000e002',
          } satisfies IdeaChange);
        },
      },
      `?idea=${idea.id}`,
    );
    await press('y');
    fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    await settle();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await settle();
    // The head's New idea (the one C presses), not the empty tab's.
    expectFocusOn(document.querySelector('button[aria-keyshortcuts="C"]'));
    view.unmount();
  });

  describe('a decision answered after the person has moved on (#2248)', () => {
    const idea = anIdea({ title: 'Geç yanıtlanan' });
    const other = anIdea({ title: 'Sonraki fikir', number: 2 });

    /** Bekleyen with `idea` open and a Yap sent, which the server answers when `answer` is called. */
    const sent = async (): Promise<{
      view: Awaited<ReturnType<typeof open>>['view'];
      answer: () => Promise<void>;
    }> => {
      const { promise, resolve } = Promise.withResolvers<IdeaChange>();
      const { view } = await open([idea, other], { decideIdea: () => promise }, `?idea=${idea.id}`);
      await press('y');
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      return {
        view,
        answer: async (): Promise<void> => {
          resolve({
            idea: { ...idea, state: { status: 'decided', decision: aDecision('do') } },
            eventId: '0190a000-0000-7000-8000-00000000e004',
          });
          await settle();
        },
      };
    };

    test('leaves them where they went', async () => {
      const { view, answer } = await sent();
      const { history } = view.world;
      await act(async () => {
        history.push('/w/acme/elsewhere');
        history.push('/w/acme/elsewhere/on');
        history.back();
        await Promise.resolve();
      });
      await settle();
      await answer();
      expect(history.read().pathname).toBe('/w/acme/elsewhere');
      view.unmount();
    });

    test('keeps the other idea they opened meanwhile', async () => {
      const { view, answer } = await sent();
      fireEvent.click(must(document.querySelector(`[data-idea-row="${other.id}"]`)));
      await settle();
      await answer();
      expect(view.world.history.read().search).toContain(other.id);
      view.unmount();
    });

    test('adds nothing to their history once they are back on the list', async () => {
      const { view, answer } = await sent();
      fireEvent.click(within(panelOf()).getByRole('button', { name: 'Close' }));
      await settle();
      const entries = view.world.history.stack.length;
      await answer();
      expect(view.world.history.stack).toHaveLength(entries);
      view.unmount();
    });

    test('keeps Forward when they went back to the list by the browser', async () => {
      const { promise, resolve } = Promise.withResolvers<IdeaChange>();
      const { view } = await open([idea, other], { decideIdea: () => promise });
      const { history } = view.world;
      fireEvent.click(must(document.querySelector(`[data-idea-row="${idea.id}"]`)));
      await settle();
      await press('y');
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      await act(async () => {
        history.back();
        await Promise.resolve();
      });
      await settle();
      const entries = history.stack.length;
      resolve({
        idea: { ...idea, state: { status: 'decided', decision: aDecision('do') } },
        eventId: '0190a000-0000-7000-8000-00000000e006',
      });
      await settle();
      expect(history.stack).toHaveLength(entries);
      view.unmount();
    });

    test('leaves the focus in a review they started', async () => {
      const { view, answer } = await sent();
      fireEvent.click(within(panelOf()).getByRole('button', { name: 'Close' }));
      await settle();
      fireEvent.click(view.getByRole('button', { name: /^Review/ }));
      await settle();
      const focused = document.activeElement;
      const entries = view.world.history.stack.length;
      await answer();
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      expectFocusOn(focused);
      expect(view.world.history.stack).toHaveLength(entries);
      view.unmount();
    });

    test('leaves a New idea they are writing alone', async () => {
      const { view, answer } = await sent();
      fireEvent.click(view.getByRole('button', { name: 'New idea' }));
      await settle();
      const entries = view.world.history.stack.length;
      await answer();
      expect(view.world.history.stack).toHaveLength(entries);
      view.unmount();
    });
  });

  describe('a decision answered once the person has left Ideas (#2270)', () => {
    const idea = anIdea({ title: 'Ayrılınca yanıtlanan', number: 7 });

    /** A Hayır with its reason sent, then the person gone to another screen before the server answers. */
    const sentThenGone = async (): Promise<{
      undone: readonly string[];
      view: Awaited<ReturnType<typeof open>>['view'];
      answer: ReturnType<typeof Promise.withResolvers<IdeaChange>>;
    }> => {
      const answer = Promise.withResolvers<IdeaChange>();
      const { view, sent } = await open(
        [idea],
        { decideIdea: () => answer.promise },
        `?idea=${idea.id}`,
      );
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Sohbette zaten var' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      await act(async () => {
        // The router reads an address the history gives back to it.
        view.world.history.push('/w/acme/elsewhere');
        view.world.history.push('/w/acme/elsewhere/on');
        view.world.history.back();
        await Promise.resolve();
      });
      await settle();
      return { view, answer, undone: sent.undone };
    };

    test('says a failure where they are, names the idea, and keeps the reason', async () => {
      const { view, answer } = await sentThenGone();
      answer.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
      await settle();
      const said = view.getByText(/^The decision was not saved\. /).closest('div');
      expect(said?.textContent).toContain(ideaKey(idea.number));
      await act(async () => {
        fireEvent.click(view.getByRole('button', { name: 'Open' }));
        await Promise.resolve();
      });
      await settle();
      await press('h');
      expect(reasonOf().value).toBe('Sohbette zaten var');
      view.unmount();
    });

    test('its Undo there, and Cmd+Z once they are back in Projects, are the one Undo (D-530)', async () => {
      const decided: IdeaChange = {
        idea: { ...idea, state: { status: 'decided', decision: aDecision('no') } },
        eventId: '0190a000-0000-7000-8000-00000000e005',
      };
      const pressed = await sentThenGone();
      pressed.answer.resolve(decided);
      await settle();
      fireEvent.click(pressed.view.getByRole('button', { name: 'Undo' }));
      await settle();
      expect(pressed.undone).toEqual([decided.eventId]);
      pressed.view.unmount();

      const { view, answer, undone } = await sentThenGone();
      answer.resolve(decided);
      await settle();
      act(() => {
        view.world.history.push(`/w/acme/projects/ideas`);
        view.world.history.push('/w/acme/elsewhere');
        view.world.history.back();
      });
      await settle();
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
      await settle();
      expect(undone).toEqual([decided.eventId]);
      // The toast that offered it goes with it.
      expect(view.queryByText(`Decision on ${ideaKey(idea.number)}: No`) === null).toBe(true);
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
      await settle();
      expect(undone).toHaveLength(1);
      view.unmount();
    });

    test('says a success with its Undo where they are', async () => {
      const { view, answer } = await sentThenGone();
      answer.resolve({
        idea: { ...idea, state: { status: 'decided', decision: aDecision('no') } },
        eventId: '0190a000-0000-7000-8000-00000000e005',
      });
      await settle();
      expect(view.getByText(`Decision on ${ideaKey(idea.number)}: No`)).toBeDefined();
      expect(view.getByRole('button', { name: 'Undo' })).toBeDefined();
      view.unmount();
    });
  });

  describe('a late decision’s reason and notice (#2367)', () => {
    const idea = anIdea({ title: 'Arada karar verilen', number: 9 });
    const theirs = aDecision('do');
    const held = (decidedBy: string | null): Idea => ({
      ...idea,
      state: { status: 'decided', decision: { ...theirs, decidedBy } },
    });

    /** A Hayır refused because a decision by `decidedBy` got there first; the idea is read again with it. */
    const refused = async (
      decidedBy: string | null,
    ): Promise<Awaited<ReturnType<typeof open>>['view']> => {
      let taken = false;
      // The Projects toasts are one stack for the page: an earlier test's notice is not this one's.
      await clearToasts();
      const { view } = await open(
        [idea],
        {
          idea: () =>
            Promise.resolve({ idea: taken ? held(decidedBy) : idea, notes: [], events: [] }),
          decideIdea: () => {
            taken = true;
            return Promise.reject(new ApiError(409, 'IDEA_DECISION_CHANGED', 'Changed.'));
          },
        },
        `?idea=${idea.id}`,
      );
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Benim gerekçem' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      return view;
    };

    test('a person refused by their own earlier decision is not told of somebody else', async () => {
      const view = await refused(meAs('owner').user.id);
      expect(view.getByText(/^Your earlier decision was saved/)).toBeDefined();
      expect(view.queryByText(/^Someone decided meanwhile/)).toBeNull();
      view.unmount();
    });

    test('does not fill their decision’s form, and says what the words were written before', async () => {
      const view = await refused(null);
      // The choice made stays open, now over their decision.
      expect(reasonOf().value).toBe('');
      expect(panelOf().textContent).toContain(
        'Not sent, written before this decision:Benim gerekçem',
      );
      const described = reasonOf().getAttribute('aria-describedby')?.split(' ') ?? [];
      expect(document.getElementById(described[0] ?? '')?.textContent).toContain('Benim gerekçem');
      view.unmount();
    });

    for (const end of ['Cancel', 'Save decision'] as const)
      test(`lets the earlier words go once the person presses ${end}`, async () => {
        const view = await refused(null);
        if (end === 'Save decision')
          fireEvent.change(reasonOf(), { target: { value: 'Yeni gerekçe' } });
        fireEvent.click(within(panelOf()).getByRole('button', { name: end }));
        await settle();
        // A save refused again keeps the words just sent, never the earlier ones.
        expect(view.world.storage.getItem(draftKey(idea.id)) !== null).toBe(
          end === 'Save decision',
        );
        expect(panelOf().textContent).not.toContain('Benim gerekçem');
        view.unmount();
      });

    /** A Hayır sent, then the person gone to `path` before the server answers. */
    const sentThenAt = async (
      path: string,
      over: () => boolean = () => false,
    ): Promise<{
      view: Awaited<ReturnType<typeof open>>['view'];
      answer: ReturnType<typeof Promise.withResolvers<IdeaChange>>;
    }> => {
      const answer = Promise.withResolvers<IdeaChange>();
      const { view } = await open(
        [idea],
        {
          decideIdea: () => answer.promise,
          me: () =>
            over()
              ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Over.'))
              : Promise.resolve(meAs('owner')),
        },
        `?idea=${idea.id}`,
      );
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Sohbette zaten var' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      await act(async () => {
        view.world.history.push(path);
        view.world.history.push(`${path}/on`);
        view.world.history.back();
        await Promise.resolve();
      });
      await settle();
      return { view, answer };
    };

    test('from another workspace, names its own and the number, and a refusal has Open', async () => {
      const { view, answer } = await sentThenAt('/w/beta');
      answer.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
      await settle();
      const said = view.getByText(/^The decision was not saved\. /).closest('div');
      expect(said?.textContent).toContain(
        `${must(meAs('owner').memberships[0]).workspace.name} · ${ideaKey(idea.number)}`,
      );
      expect(view.getByRole('button', { name: 'Open' })).toBeDefined();
      view.unmount();
    });

    test('says nothing once nobody is signed in', async () => {
      const { view, answer } = await sentThenAt('/w/acme/elsewhere');
      // What a sign-out does before the answer comes: the words sent go with the person's other ones.
      expect(view.world.storage.getItem(draftKey(idea.id))).not.toBeNull();
      act(() => {
        view.world.client.clear();
        forgetPersonalData(view.world.storage);
        personLeft();
      });
      expect(view.world.storage.getItem(draftKey(idea.id))).toBeNull();
      answer.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
      await settle();
      expect(view.queryByText(/^The decision was not saved/)).toBeNull();
      view.unmount();
    });

    test('says nothing of a session that has ended', async () => {
      let ended = false;
      const { view, answer } = await sentThenAt('/w/acme/elsewhere', () => ended);
      ended = true;
      answer.reject(new ApiError(401, 'UNAUTHENTICATED', 'Over.'));
      await settle();
      expect(view.queryByText(/^The decision was not saved/)).toBeNull();
      view.unmount();
    });
  });

  describe('a session that ended under a person’s act (#2367)', () => {
    let ended = false;
    const refusal = (): ApiError => new ApiError(401, 'UNAUTHENTICATED', 'Over.');
    const over = (): Promise<never> => {
      ended = true;
      return Promise.reject(refusal());
    };
    /** The identity, refused too once the session is over. */
    const me = (): Promise<MeResponse> =>
      ended ? Promise.reject(refusal()) : Promise.resolve(meAs('owner'));
    const idea = anIdea({ title: 'Oturumu düşen', number: 11 });
    beforeEach(() => {
      ended = false;
    });

    /** The identity read again is what brings the sign-in screen up, as after every act refused this way. */
    const expectSignInAsked = async (
      api: Parameters<typeof open>[1],
      act_: () => Promise<void>,
      said: RegExp,
    ): Promise<Awaited<ReturnType<typeof open>>['view']> => {
      await clearToasts();
      const { view } = await open([idea], { me, ...api }, `?idea=${idea.id}`);
      const asked = spyOn(view.world.client, 'invalidateQueries');
      await act_();
      await settle();
      expect(asked).toHaveBeenCalledWith({ queryKey: keys.me, refetchType: 'all' });
      expect(view.queryByText(said)).toBeNull();
      return view;
    };

    const decideNo = async (): Promise<void> => {
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Kalacak gerekçe' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
    };

    test('a decision asks for a sign-in, and its words wait for the same person', async () => {
      const view = await expectSignInAsked({ decideIdea: over }, decideNo, /was not saved/);
      // In the browser's storage: it outlives a sign-in that loads the page again.
      expect(view.world.storage.getItem(draftKey(idea.id))).toContain('Kalacak gerekçe');
      // Somebody else signing in here finds nothing of it.
      claimFor(view.world.storage, 'somebody-else');
      expect(view.world.storage.getItem(draftKey(idea.id))).toBeNull();
      view.unmount();
    });

    test('an Undo asks for a sign-in', async () => {
      const view = await expectSignInAsked(
        { undoIdea: over },
        async () => {
          await decideNo();
          await settle();
          fireEvent.click(within(document.body).getByRole('button', { name: 'Undo' }));
        },
        /could not be undone/i,
      );
      view.unmount();
    });

    test('a score asks for a sign-in', async () => {
      const view = await expectSignInAsked(
        { scoreIdea: over },
        async () => {
          await press('3');
          await press('4');
          await press('7');
        },
        /^The score was not saved/,
      );
      view.unmount();
    });
  });

  describe('an act refused once by a 401 while the session holds says it was not saved (#2400)', () => {
    const once = (): Promise<never> =>
      Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Not this time.'));
    const idea = anIdea({ title: 'Oturumu süren', number: 12 });
    const decided = anIdea({
      title: 'Karar verilmiş',
      number: 13,
      state: { status: 'decided', decision: aDecision('later') },
    });
    const buttonOf = (words: string): HTMLElement =>
      must(
        [...panelOf().querySelectorAll('button')].find((button) =>
          `${button.textContent} ${button.getAttribute('aria-label') ?? ''}`.includes(words),
        ),
      );
    const decideNo = async (): Promise<void> => {
      await press('h');
      fireEvent.change(reasonOf(), { target: { value: 'Kalacak gerekçe' } });
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
    };

    const acts: readonly (readonly [
      name: string,
      api: Parameters<typeof open>[1],
      act: () => Promise<void>,
      said: string,
    ])[] = [
      ['a decision', { decideIdea: once }, decideNo, 'The decision was not saved'],
      [
        'an Undo',
        { undoIdea: once },
        async (): Promise<void> => {
          await decideNo();
          fireEvent.click(within(document.body).getByRole('button', { name: 'Undo' }));
        },
        'The decision was not undone',
      ],
      [
        'a score',
        { scoreIdea: once },
        async (): Promise<void> => {
          await press('3');
          await press('4');
          await press('7');
        },
        'The score was not saved',
      ],
      [
        'a vote',
        { voteIdea: once },
        (): Promise<void> => {
          fireEvent.click(buttonOf('0 votes'));
          return Promise.resolve();
        },
        'Your vote was not saved',
      ],
      [
        'a follow',
        { followIdea: once, unfollowIdea: once },
        (): Promise<void> => {
          fireEvent.click(buttonOf('Follow'));
          return Promise.resolve();
        },
        'Following was not changed',
      ],
      [
        'a note',
        { addIdeaNote: once },
        (): Promise<void> => {
          const note = must(
            panelOf().querySelector<HTMLTextAreaElement>('textarea[placeholder="Add a note"]'),
          );
          fireEvent.change(note, { target: { value: 'Kalacak not' } });
          fireEvent.keyDown(note, { key: 'Enter', metaKey: true });
          return Promise.resolve();
        },
        'The note was not added',
      ],
    ];
    test.each(acts)('%s', async (_, api, act_, said) => {
      await clearToasts();
      const { view } = await open([idea], api, `?idea=${idea.id}`);
      await act_();
      await settle();
      expect(await view.findByText(said)).toBeTruthy();
      // The session holds: nobody is told that it ended.
      expect(view.queryByText(/Your session ended/)).toBeNull();
      view.unmount();
    });

    test('a re-evaluation', async () => {
      await clearToasts();
      const { view } = await open(
        [decided],
        { reconsiderIdea: once },
        `?view=decided&idea=${decided.id}`,
      );
      fireEvent.click(buttonOf('Reconsider now'));
      await settle();
      expect(await view.findByText('The decision was not saved')).toBeTruthy();
      view.unmount();
    });
  });

  describe('a Yap’s moment (D-468)', () => {
    let animations: ReturnType<typeof holdingAnimations>;
    beforeEach(() => {
      animations = holdingAnimations();
    });
    afterEach(() => {
      endMoment();
      animations.stop();
    });

    /** Fikirler with `idea` open and a Yap sent, which the server answers when `answer` is called. */
    const asked = async (
      idea: Idea,
      others: readonly Idea[] = [],
    ): Promise<{ view: Awaited<ReturnType<typeof open>>['view']; answer: () => Promise<void> }> => {
      const { promise, resolve } = Promise.withResolvers<IdeaChange>();
      const { view } = await open(
        [idea, ...others],
        { decideIdea: () => promise },
        `?idea=${idea.id}`,
      );
      await press('y');
      fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
      await settle();
      expect(momentPlaying()).toBe(false);
      return {
        view,
        answer: async (): Promise<void> => {
          resolve({
            idea: { ...idea, state: { status: 'decided', decision: aDecision('do') } },
            eventId: '0190a000-0000-7000-8000-00000000e003',
          });
          await settle();
        },
      };
    };

    test('plays once the server has taken it', async () => {
      const { view, answer } = await asked(anIdea({ title: 'Kapanan pencere' }));
      await answer();
      expect(document.querySelector('.moment-layer aside')?.textContent).toContain(
        'Kapanan pencere',
      );
      view.unmount();
    });

    test('does not play over a window the person closed while it was asked', async () => {
      const { view, answer } = await asked(anIdea({ title: 'Kapatılan pencere' }));
      fireEvent.click(within(panelOf()).getByRole('button', { name: 'Close' }));
      await settle();
      expect(document.querySelector('[data-idea-panel]')).toBeNull();
      await answer();
      expect(momentPlaying()).toBe(false);
      view.unmount();
    });

    test('does not play over another idea the person went on to', async () => {
      const second = anIdea({ title: 'İkinci fikir' });
      const { view, answer } = await asked(anIdea({ title: 'Birinci fikir' }), [second]);
      act(() => {
        must(panelOf().querySelector<HTMLElement>('h2')).focus();
      });
      await press('j');
      expect(view.world.history.stack.at(-1)).toContain(second.id);
      await answer();
      expect(momentPlaying()).toBe(false);
      view.unmount();
    });

    test('that cannot be prepared never keeps the decision from being sent', async () => {
      const own = globalThis.reportError;
      const reported: unknown[] = [];
      globalThis.reportError = (error: unknown): void => {
        reported.push(error);
      };
      const broken = new Error('no animations here');
      Element.prototype.getAnimations = (): Animation[] => {
        throw broken;
      };
      try {
        const idea = anIdea({ title: 'Süssüz karar' });
        const { view, sent } = await open([idea], {}, `?idea=${idea.id}`);
        await press('y');
        fireEvent.keyDown(reasonOf(), { key: 'Enter', metaKey: true });
        await settle();
        expect(sent.decisions).toEqual([{ value: 'do', basedOn: null }]);
        expect(reported).toEqual([broken]);
        expect(momentPlaying()).toBe(false);
        view.unmount();
      } finally {
        globalThis.reportError = own;
      }
    });
  });

  test('a note sent again after a lost answer is the same note, though the notes were drawn again between', async () => {
    const idea = anIdea({ title: 'Not kimliği' });
    const ids: string[] = [];
    const { view } = await open(
      [idea],
      {
        addIdeaNote: (_workspace, _idea, request) => {
          ids.push(request.id);
          return Promise.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
        },
      },
      `?idea=${idea.id}`,
    );
    const note = (): HTMLTextAreaElement =>
      must(panelOf().querySelector<HTMLTextAreaElement>('textarea[placeholder="Add a note"]'));
    const send = async (): Promise<void> => {
      fireEvent.change(note(), { target: { value: 'Tekrar gönderilen not' } });
      fireEvent.click(view.getByRole('button', { name: 'Add note' }));
      await settle();
    };
    await send();
    fireEvent.click(view.getByRole('tab', { name: /History/ }));
    await settle();
    fireEvent.click(view.getByRole('tab', { name: /Notes/ }));
    await settle();
    expect(note().value).toBe('Tekrar gönderilen not');
    await send();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    view.unmount();
  });
});
