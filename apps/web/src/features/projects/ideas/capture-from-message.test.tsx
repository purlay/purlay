/**
 * Fikre dönüştür, as a person meets it in a channel (D-450 §11.5, D-460): two taps save the message as an idea, its title the
 * first sentence; the toast offers Düzenle and Geri al; the note under the message says it for this person; the next opening
 * of the menu offers "Fikri aç"; a guest, and a server or workspace without Projects, is offered nothing and asks nothing.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type {
  Idea,
  IdeaDetailAnswer,
  IdeaFromMessageRequest,
  MeResponse,
  UpdateIdeaRequest,
} from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { closeModuleLayer } from '../../../modules/module-layer';
import { mountChannel, page, settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { singleKeysKey } from '../../shortcuts/single-keys';
import { memoryStorage } from '../../../testing/fakes';
import { aChannel, aMessage, aSession, ME } from '../../../testing/fixtures';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import { anIdea } from '../testing/idea-world';
import { must } from '../testing/project-world';

installDom();

const SAID = 'Taşınan işin alt işleri de gitsin. Geçen hafta 6 alt iş kaldı.';
const attachmentOnly = aMessage(2, { content: '' });

// A message of its own for each test: the note a test leaves is kept for the page's life, as a person's is.
let next = 10;
let said = aMessage(next, { content: SAID });
beforeEach(() => {
  next += 1;
  said = aMessage(next, { content: SAID });
});
// The shell's layer outlives a page, as a dialog opened from a menu does: one a test left open is closed with it.
afterEach(closeModuleLayer);

const withProjects = (over: Partial<MeResponse> = {}): MeResponse => ({
  ...aSession(),
  modules: ['chat', 'projects'],
  ...over,
});

const asGuest = (): MeResponse => {
  const session = withProjects();
  return {
    ...session,
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: 'member',
      access: { kind: 'guest', historySince: '2026-01-01T00:00:00.000Z', expiresAt: null },
    })),
  };
};

/** A server of ideas from messages: what was asked of it, and what it holds. */
const aServer = (
  options: {
    readonly session?: MeResponse;
    readonly held?: Idea | null;
    readonly convert?: (messageId: string, input: IdeaFromMessageRequest) => Promise<Idea>;
    readonly remove?: () => Promise<void>;
    readonly update?: () => Promise<Idea>;
  } = {},
): {
  readonly lookups: string[];
  readonly conversions: IdeaFromMessageRequest[];
  readonly updates: UpdateIdeaRequest[];
  readonly removed: string[];
  held: Idea | null;
  readonly api: Record<string, unknown>;
} => {
  const server = {
    lookups: [] as string[],
    conversions: [] as IdeaFromMessageRequest[],
    updates: [] as UpdateIdeaRequest[],
    removed: [] as string[],
    held: options.held ?? null,
    api: {
      me: (): Promise<MeResponse> => Promise.resolve(options.session ?? withProjects()),
      ideaOfMessage: (_workspaceId: string, messageId: string): Promise<Idea | null> => {
        server.lookups.push(messageId);
        return Promise.resolve(server.held);
      },
      ideaFromMessage: (messageId: string, input: IdeaFromMessageRequest): Promise<Idea> => {
        server.conversions.push(input);
        if (options.convert !== undefined) return options.convert(messageId, input);
        const idea = anIdea({
          id: input.id,
          number: 12,
          title: input.title,
          origin: { source: 'chat', messageId },
        });
        server.held = idea;
        return Promise.resolve(idea);
      },
      idea: (): Promise<IdeaDetailAnswer> =>
        server.held === null
          ? Promise.reject(new ApiError(404, 'IDEA_NOT_FOUND', 'Gone'))
          : Promise.resolve({ idea: server.held, notes: [], events: [] }),
      updateIdea: (
        _workspaceId: string,
        ideaId: string,
        input: UpdateIdeaRequest,
      ): Promise<Idea> => {
        server.updates.push(input);
        if (options.update !== undefined) return options.update();
        const idea = { ...(server.held ?? anIdea({ id: ideaId })), ...input } as Idea;
        server.held = idea;
        return Promise.resolve(idea);
      },
      deleteIdea: (_workspaceId: string, ideaId: string): Promise<void> => {
        server.removed.push(ideaId);
        if (options.remove !== undefined) return options.remove();
        server.held = null;
        return Promise.resolve();
      },
    },
  };
  return server;
};

type View = Awaited<ReturnType<typeof mountChannel>>;

const rowOf = (view: View, id: string): HTMLElement => {
  const row = view.container.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
  if (row === null) throw new Error(`no row for ${id}`);
  return row;
};

/** Opens a message's More menu, its module items drawn by their own chunk, not as they are while it loads. */
const openMenu = async (view: View, id: string): Promise<void> => {
  await pressOnBar(within(rowOf(view, id)).getByRole('button', { name: 'More' }), person());
  await settle();
  await waitFor(() => {
    expect(document.querySelector('[role="menuitem"][data-disabled]')).toBeNull();
  });
};

const itemNames = (view: View): string[] =>
  view.getAllByRole('menuitem').map((item) => item.textContent);

const toastText = (view: View): string =>
  view
    .getAllByRole('status')
    .map((region) => region.textContent)
    .join('|');

const noteOf = (view: View, id: string): HTMLAnchorElement | null =>
  rowOf(view, id).querySelector<HTMLAnchorElement>('[data-message-note]');

const mount = async (server: ReturnType<typeof aServer>): Promise<View> =>
  await mountChannel({ messages: page([said, attachmentOnly]), api: server.api });

describe('a message becomes an idea', () => {
  test('in two taps: after Remind me…, saved at once under the first sentence, said with Edit and Undo and under the message', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      const names = itemNames(view);
      expect(names.slice(names.indexOf('Remind me…'), names.indexOf('Remind me…') + 2)).toEqual([
        'Remind me…',
        'Turn into ideaF',
      ]);
      expect(server.lookups).toEqual([said.id]);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      expect(server.conversions).toHaveLength(1);
      expect(server.conversions[0]?.title).toBe('Taşınan işin alt işleri de gitsin.');
      expect(toastText(view)).toContain('F-12 added to Ideas');
      expect(view.getByRole('button', { name: 'Edit' })).toBeDefined();
      expect(view.getByRole('button', { name: 'Undo' })).toBeDefined();
      const note = noteOf(view, said.id);
      expect(note?.textContent).toBe('F-12 added to Ideas');
      const address = `/w/acme/projects/ideas?idea=${server.conversions[0]?.id ?? ''}`;
      expect(note?.getAttribute('href')).toBe(address);
      // A click with a modifier is the browser's (a new tab); a plain one opens the idea here.
      const before = view.world.history.stack.length;
      if (note !== null) fireEvent.click(note, { ctrlKey: true });
      expect(view.world.history.stack).toHaveLength(before);
      if (note !== null) fireEvent.click(note);
      expect(view.world.history.stack.at(-1)).toBe(address);
    } finally {
      view.unmountAll();
    }
  });

  test('the next opening asks again and offers the idea itself, which it opens', async () => {
    const server = aServer({ held: anIdea({ number: 59 }) });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await waitFor(() => {
        expect(view.getByRole('menuitem', { name: /Open idea: F-59/ })).toBeDefined();
      });
      await person().click(view.getByRole('menuitem', { name: /Open idea: F-59/ }));
      expect(view.world.history.stack.at(-1)).toContain('/w/acme/projects/ideas?idea=');
      expect(server.conversions).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });

  test('F in the open menu turns it into an idea, though Forward… starts with F too; a modifier does not', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      // Deliberate (D-450): the item's own key wins over typeahead to Forward…, which the arrows still reach.
      expect(itemNames(view)).toContain('Forward…');
      await person().keyboard('{Meta>}f{/Meta}');
      expect(server.conversions).toEqual([]);
      await person().keyboard('f');
      await settle();
      expect(server.conversions).toHaveLength(1);
    } finally {
      view.unmountAll();
    }
  });

  test('with single keys off (D-453), F chooses nothing and the item draws no key; a click still turns it', async () => {
    const server = aServer();
    const storage = memoryStorage();
    storage.setItem(singleKeysKey(ME.id), 'off');
    const view = await mountChannel({
      messages: page([said, attachmentOnly]),
      api: server.api,
      storage,
    });
    try {
      await openMenu(view, said.id);
      const item = view.getByRole('menuitem', { name: /Turn into idea/ });
      expect(item.querySelector('kbd')).toBeNull();
      expect(item.getAttribute('aria-keyshortcuts')).toBeNull();
      await person().keyboard('f');
      await settle();
      expect(server.conversions).toEqual([]);
      await person().click(item);
      await settle();
      expect(server.conversions).toHaveLength(1);
    } finally {
      view.unmountAll();
    }
  });

  test.each([
    ['answered', undefined],
    [
      'gone already (404)',
      (): Promise<void> => Promise.reject(new ApiError(404, 'IDEA_NOT_FOUND', 'Gone')),
    ],
  ])(
    'Undo, %s, takes the idea away, and the note with it, the focus back on the message',
    async (_, remove) => {
      const server = aServer(remove === undefined ? {} : { remove });
      const view = await mount(server);
      try {
        await openMenu(view, said.id);
        await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
        await settle();
        await person().click(view.getByRole('button', { name: 'Undo' }));
        await settle();
        expect(server.removed).toEqual([server.conversions[0]?.id ?? '']);
        expect(noteOf(view, said.id)).toBeNull();
        expect(toastText(view)).toContain('F-12 removed from Ideas');
        expectFocusOn(rowOf(view, said.id));
      } finally {
        view.unmountAll();
      }
    },
  );

  test('after the toast, the menu keeps the Undo while the note is there: Remove from Ideas', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      await person().click(view.getByRole('button', { name: 'Close' }));
      await openMenu(view, said.id);
      const names = itemNames(view);
      expect(names.slice(names.indexOf('Remind me…') + 1, names.indexOf('Remind me…') + 3)).toEqual(
        ['Open idea: F-12F', 'Remove from Ideas'],
      );
      await person().click(view.getByRole('menuitem', { name: 'Remove from Ideas' }));
      await settle();
      expect(server.removed).toEqual([server.conversions[0]?.id ?? '']);
      expect(noteOf(view, said.id)).toBeNull();
      await openMenu(view, said.id);
      expect(view.queryByRole('menuitem', { name: 'Remove from Ideas' })).toBeNull();
      expect(view.getByRole('menuitem', { name: 'Turn into idea' })).toBeDefined();
    } finally {
      view.unmountAll();
    }
  });

  test('a failed Undo, and a failed conversion, offer Retry, which asks again', async () => {
    let removals = 0;
    let conversions = 0;
    const server = aServer({
      convert: (messageId, input) => {
        conversions += 1;
        return conversions === 1
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(
              anIdea({ id: input.id, number: 12, origin: { source: 'chat', messageId } }),
            );
      },
      remove: () => {
        removals += 1;
        return removals === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'Down'))
          : Promise.resolve();
      },
    });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      await person().click(view.getByRole('button', { name: 'Retry' }));
      await settle();
      expect(server.conversions).toHaveLength(2);
      expect(noteOf(view, said.id)).not.toBeNull();
      await person().click(view.getByRole('button', { name: 'Undo' }));
      await settle();
      expect(toastText(view)).toContain('F-12 was not removed');
      await person().click(view.getByRole('button', { name: 'Retry' }));
      await settle();
      expect(server.removed).toHaveLength(2);
      expect(noteOf(view, said.id)).toBeNull();
    } finally {
      view.unmountAll();
    }
  });

  test('an Undo the server refuses (others took it up) keeps the idea and its note, and says why', async () => {
    const server = aServer({
      remove: () => Promise.reject(new ApiError(403, 'IDEA_DECIDERS_ONLY', 'Deciders only')),
    });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      await person().click(view.getByRole('button', { name: 'Undo' }));
      await settle();
      expect(noteOf(view, said.id)).not.toBeNull();
      expect(toastText(view)).toContain('F-12 stays');
    } finally {
      view.unmountAll();
    }
  });

  test('Edit opens the same idea, saved over it, and gives focus back to the message', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      await person().click(view.getByRole('button', { name: 'Edit' }));
      await settle();
      const dialog = await view.findByRole('dialog', { name: 'Edit F-12' });
      const title = within(dialog).getByLabelText<HTMLInputElement>('Title');
      expect(title.value).toBe('Taşınan işin alt işleri de gitsin.');
      fireEvent.change(title, { target: { value: 'Alt işler de taşınsın' } });
      fireEvent.keyDown(title, { key: 'Enter' });
      await settle();
      expect(server.updates).toEqual([{ title: 'Alt işler de taşınsın' }]);
      expect(server.conversions).toHaveLength(1);
      expect(view.queryByRole('dialog')).toBeNull();
      expect(toastText(view)).toContain('F-12 updated');
      await waitFor(() => {
        expectFocusOn(rowOf(view, said.id));
      });
    } finally {
      view.unmountAll();
    }
  });

  const openEdit = async (view: View): Promise<HTMLElement> => {
    await person().click(view.getByRole('button', { name: 'Edit' }));
    await settle();
    return await view.findByRole('dialog', { name: 'Edit F-12' });
  };
  const titleOf = (dialog: HTMLElement): HTMLInputElement =>
    within(dialog).getByLabelText<HTMLInputElement>('Title');

  test('an Edit left by accident is offered again, with the words; Cancel lets them go (#2483)', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      const dialog = await openEdit(view);
      fireEvent.change(titleOf(dialog), { target: { value: 'Yarım kalan' } });
      fireEvent.keyDown(titleOf(dialog), { key: 'Escape' });
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
      const again = await openEdit(view);
      expect(titleOf(again).value).toBe('Yarım kalan');
      expect(within(again).getByText('The draft you closed is back')).toBeDefined();
      await person().click(within(again).getByRole('button', { name: 'Cancel' }));
      await settle();
      expect(view.queryByRole('button', { name: 'Edit' })).toBeNull();
      expect(server.updates).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });

  test('Clear puts an Edit that came back to what is saved, and sends nothing (#2483)', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      const dialog = await openEdit(view);
      const saved = titleOf(dialog).value;
      fireEvent.change(titleOf(dialog), { target: { value: 'Yarım kalan' } });
      fireEvent.keyDown(titleOf(dialog), { key: 'Escape' });
      await settle();
      const again = await openEdit(view);
      await person().click(within(again).getByRole('button', { name: 'Clear' }));
      expect(titleOf(again).value).toBe(saved);
      expect(within(again).queryByText('The draft you closed is back')).toBeNull();
      expect(server.updates).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });

  test('an Edit says what somebody else changed before it sends, and never sends a field left alone (#2483)', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      const dialog = await openEdit(view);
      fireEvent.change(titleOf(dialog), { target: { value: 'Benim başlığım' } });
      server.held = anIdea({
        ...must(server.held),
        title: 'Onların başlığı',
        note: 'Onların notu',
      });
      fireEvent.keyDown(titleOf(dialog), { key: 'Enter' });
      await settle();
      expect(server.updates).toEqual([]);
      expect(within(dialog).getByText(/Changed meanwhile: Title\./)).toBeDefined();
      expect(within(dialog).getByText(/Not saved yet/)).toBeDefined();
      expect(titleOf(dialog).value).toBe('Benim başlığım');
      fireEvent.keyDown(titleOf(dialog), { key: 'Enter' });
      await settle();
      expect(server.updates).toEqual([{ title: 'Benim başlığım' }]);
      expect(view.queryByRole('dialog')).toBeNull();
    } finally {
      view.unmountAll();
    }
  });

  test.each([
    [
      'taken away meanwhile',
      404,
      'IDEA_NOT_FOUND',
      'F-12 is no longer there; the change cannot be saved',
    ],
    ['decided on meanwhile', 403, 'IDEA_DECIDERS_ONLY', 'Only owners and admins change F-12 now'],
    ['not reached', 500, 'INTERNAL', 'The change was not saved; what you wrote is still here'],
  ] as const)(
    'an Edit whose idea was %s says so in the dialog, which stays',
    async (_, status, code, words) => {
      const server = aServer({ update: () => Promise.reject(new ApiError(status, code, 'No')) });
      const view = await mount(server);
      try {
        await openMenu(view, said.id);
        await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
        await settle();
        await person().click(view.getByRole('button', { name: 'Edit' }));
        const dialog = await view.findByRole('dialog', { name: 'Edit F-12' });
        fireEvent.change(titleOf(dialog), { target: { value: 'Başka' } });
        fireEvent.keyDown(titleOf(dialog), { key: 'Enter' });
        await settle();
        expect(dialog.textContent).toContain(words);
        expect(view.getByRole('dialog', { name: 'Edit F-12' })).toBeDefined();
      } finally {
        view.unmountAll();
      }
    },
  );

  test('a message somebody turned into an idea meanwhile opens theirs, with nothing to undo and no note', async () => {
    const theirs = anIdea({ number: 3 });
    const server = aServer({ convert: () => Promise.resolve(theirs) });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      expect(toastText(view)).toContain('This message is already idea F-3');
      expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
      expect(noteOf(view, said.id)).toBeNull();
      await person().click(view.getByRole('button', { name: 'Open' }));
      expect(view.world.history.stack.at(-1)).toContain(`idea=${theirs.id}`);
    } finally {
      view.unmountAll();
    }
  });

  test.each([
    ['a lost answer', (): Error => new TypeError('Failed to fetch'), true],
    ['the server’s own failure', (): Error => new ApiError(500, 'INTERNAL', 'Down'), true],
    ['a refusal', (): Error => new ApiError(400, 'VALIDATION_FAILED', 'Bad title'), false],
  ])(
    'a try again after %s goes under the same id only if it may have been saved',
    async (_, failure, same) => {
      let lost = true;
      const server = aServer({
        convert: (messageId, input) => {
          if (lost) {
            lost = false;
            return Promise.reject(failure());
          }
          return Promise.resolve(
            anIdea({ id: input.id, number: 12, origin: { source: 'chat', messageId } }),
          );
        },
      });
      const view = await mount(server);
      try {
        await openMenu(view, said.id);
        await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
        await settle();
        expect(toastText(view)).toContain('The message did not become an idea');
        await openMenu(view, said.id);
        await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
        await settle();
        const [first, second] = server.conversions.map((input) => input.id);
        expect(server.conversions).toHaveLength(2);
        expect(first === second).toBe(same);
        // Either way it is this person's own: saved, with its note.
        expect(noteOf(view, said.id)).not.toBeNull();
      } finally {
        view.unmountAll();
      }
    },
  );

  test('a message deleted meanwhile says so', async () => {
    const server = aServer({
      convert: () => Promise.reject(new ApiError(404, 'MESSAGE_NOT_FOUND', 'No such message')),
    });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      await person().click(view.getByRole('menuitem', { name: /Turn into idea/ }));
      await settle();
      expect(toastText(view)).toContain('The message is no longer there');
      expect(noteOf(view, said.id)).toBeNull();
    } finally {
      view.unmountAll();
    }
  });
});

describe('offered to nobody else', () => {
  test('a message with no words (an attachment alone) offers nothing and asks nothing', async () => {
    const server = aServer();
    const view = await mount(server);
    try {
      await openMenu(view, attachmentOnly.id);
      expect(itemNames(view).some((name) => name.includes('idea'))).toBe(false);
      expect(server.lookups).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });

  test('a guest is offered nothing, and nothing is asked', async () => {
    const server = aServer({ session: asGuest() });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      expect(itemNames(view).some((name) => name.includes('idea'))).toBe(false);
      expect(server.lookups).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });

  test.each(['private', 'direct_message'] as const)(
    'a message in a %s channel is offered nothing, F does nothing, and nothing is asked (the owner, 2026-12-22)',
    async (type) => {
      const server = aServer();
      const view = await mountChannel({
        messages: page([said]),
        channels: [aChannel(said.channelId, type === 'private' ? 'quiet' : null, { type })],
        api: server.api,
      });
      try {
        await openMenu(view, said.id);
        expect(itemNames(view)).toContain('Remind me…');
        expect(itemNames(view).some((name) => name.includes('idea'))).toBe(false);
        await person().keyboard('f');
        await settle();
        expect(server.lookups).toEqual([]);
        expect(server.conversions).toEqual([]);
      } finally {
        view.unmountAll();
      }
    },
  );

  test('where Projects is not run, nothing is offered', async () => {
    const server = aServer({ session: withProjects({ modules: ['chat'] }) });
    const view = await mount(server);
    try {
      await openMenu(view, said.id);
      expect(itemNames(view).some((name) => name.includes('idea'))).toBe(false);
      expect(server.lookups).toEqual([]);
    } finally {
      view.unmountAll();
    }
  });
});
