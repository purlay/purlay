/**
 * An item's "Mentioned in" in the panel (D-391, D-395): messages from chat and the descriptions and comments of Projects, two
 * lists that page, load and fail on their own; each row a link to where the item was named; the fixed line that only places
 * the reader may open are listed, said to everyone and counting nothing.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  ItemMention,
  ItemMentionPage,
  MeResponse,
  MessageMention,
  MessageMentionPage,
} from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { ALICE, IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { ItemMentions } from './item-mentions';

installDom();

const TARGET = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const SOURCE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const MESSAGE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b73';
const NOW = new Date().toISOString();

const aMessage = (n: number, over: Partial<MessageMention> = {}): MessageMention => ({
  messageId: `0199155c-8100-7b7f-8c11-2a4d3f9e1c${n.toString().padStart(2, '0')}`,
  parentId: null,
  channelId: IDS.deploys,
  channelName: 'deploys',
  sender: ALICE,
  sentAt: NOW,
  content: `Hold the release until [WEB-12](purlay:item/${TARGET}) is fixed ${String(n)}`,
  ...over,
});

const aMention = (n: number, over: Partial<ItemMention> = {}): ItemMention => ({
  source: 'comment',
  item: { id: SOURCE, key: 'IZM-3', title: 'Pay by card' },
  commentId: `0199155c-8100-7b7f-8c11-2a4d3f9e1d${n.toString().padStart(2, '0')}`,
  referencedBy: ALICE.id,
  referencedAt: NOW,
  excerpt: `Same root cause as WEB-12 ${String(n)}`,
  ...over,
});

const withChat = (): MeResponse => ({ ...aSession(), modules: ['chat', 'projects'] });
const projectsOnly = (): MeResponse => ({ ...aSession(), modules: ['projects'] });

interface Asked {
  readonly projects: { cursor?: string; limit?: number }[];
  readonly chat: { before?: string; limit?: number }[];
}

const show = async (
  over: Partial<Api>,
  {
    session = withChat(),
    itemKey = 'WEB-12',
    locale = 'en',
  }: { session?: MeResponse; itemKey?: string | null; locale?: 'en' | 'tr' } = {},
): Promise<{ view: Awaited<ReturnType<typeof renderApp>>; asked: Asked }> => {
  const asked: Asked = { projects: [], chat: [] };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <ItemMentions itemId={TARGET} itemKey={itemKey} people={[ALICE]} />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        me: () => Promise.resolve(session),
        itemMentions: (workspace, item, page, signal) => {
          asked.projects.push(page ?? {});
          return (
            over.itemMentions ??
            ((): Promise<ItemMentionPage> => Promise.resolve({ data: [], nextCursor: null }))
          )(workspace, item, page, signal);
        },
        recordMentions: (workspace, item, page, signal) => {
          asked.chat.push(page ?? {});
          return (
            over.recordMentions ??
            ((): Promise<MessageMentionPage> => Promise.resolve({ data: [], nextCursor: null }))
          )(workspace, item, page, signal);
        },
      }),
      locale,
    },
  );
  await settle();
  return { view, asked };
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const NOTE = 'Only places you can open are listed.';

describe('Mentioned in', () => {
  test('lists the messages and the Projects places in two groups, each row a link to where the item was named', async () => {
    const message = aMessage(1);
    const reply = aMessage(2, { parentId: MESSAGE, sender: null, channelName: null });
    const { view } = await show({
      recordMentions: () => Promise.resolve({ data: [message, reply], nextCursor: null }),
      itemMentions: () =>
        Promise.resolve({
          data: [
            aMention(1),
            aMention(2, { source: 'description', commentId: null, referencedBy: null }),
          ],
          nextCursor: null,
        }),
    });
    const section = view.getByRole('region', { name: 'Mentioned in' });
    expect(
      within(section).getByRole('heading', { name: 'Mentioned in', level: 3 }).textContent,
    ).toBe('Mentioned in');
    const messages = within(section).getByRole('list', { name: 'Messages' });
    const rows = within(messages).getAllByRole('link');
    expect(rows[0]?.getAttribute('href')).toBe(
      `/w/acme/c/${IDS.deploys}?message=${message.messageId}`,
    );
    // The words are read, never the address: the reference is the label its author typed.
    expect(rows[0]?.textContent).toContain('Hold the release until WEB-12 is fixed 1');
    expect(rows[0]?.textContent).not.toContain('purlay:item');
    expect(rows[0]?.textContent).toContain('Alice');
    expect(rows[0]?.textContent).toContain('deploys');
    const places = within(section).getByRole('list', { name: 'In Projects' });
    const links = within(places).getAllByRole('link');
    expect(links[0]?.getAttribute('href')).toBe(
      `/w/acme/projects/none?item=${SOURCE}&comment=${aMention(1).commentId ?? ''}`,
    );
    expect(links[0]?.textContent).toContain('Comment on');
    expect(links[0]?.textContent).toContain('IZM-3');
    expect(links[0]?.textContent).toContain('Same root cause as WEB-12 1');
    expect(links[1]?.getAttribute('href')).toBe(`/w/acme/projects/none?item=${SOURCE}`);
    expect(links[1]?.textContent).toContain('Description of');
    expect(within(section).getByText(NOTE)).toBeTruthy();
    await expectNoAxeViolations(view.container);
  });

  test('asks five of each group at first, and Show more reads the next page of that group alone', async () => {
    const first = Array.from({ length: 5 }, (_, n) => aMention(n + 1));
    const { view, asked } = await show({
      itemMentions: (_w, _i, page) =>
        Promise.resolve(
          page?.cursor === undefined
            ? { data: first, nextCursor: 'more' }
            : { data: [aMention(6)], nextCursor: null },
        ),
    });
    expect(asked.projects).toEqual([{ limit: 5 }]);
    expect(asked.chat).toEqual([{ limit: 5 }]);
    const places = view.getByRole('list', { name: 'In Projects' });
    expect(within(places).getAllByRole('link')).toHaveLength(5);
    const more = view.getByRole('button', { name: 'Show more in Projects' });
    fireEvent.click(more);
    await settle();
    expect(asked.projects.at(-1)?.cursor).toBe('more');
    expect(asked.projects.at(-1)?.limit).toBeGreaterThan(5);
    expect(within(places).getAllByRole('link')).toHaveLength(6);
    expect(asked.chat).toHaveLength(1);
    expect(view.queryByRole('button', { name: 'Show more in Projects' })).toBeNull();
  });

  test('with nothing in either group it says so, with the key to type, and still the fixed line', async () => {
    const { view } = await show({});
    expect(view.getByText('No mentions yet')).toBeTruthy();
    expect(view.getByText(/WEB-12/)).toBeTruthy();
    expect(view.getByText(NOTE)).toBeTruthy();
    expect(view.queryByRole('list')).toBeNull();
  });

  test('draws no count, however many places there are', async () => {
    const { view } = await show({
      itemMentions: () => Promise.resolve({ data: [aMention(1), aMention(2)], nextCursor: 'more' }),
    });
    const heading = view.getByRole('heading', { level: 3 });
    expect(heading.parentElement?.textContent).toBe('Mentioned in');
  });

  test('says each group is loading, and shows nothing but placeholders until it answers', async () => {
    let answer: (page: { data: MessageMention[]; nextCursor: null }) => void = () => undefined;
    const { view } = await show({
      recordMentions: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    expect(view.getByRole('region', { name: 'Mentioned in' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    expect(view.getAllByText('Loading messages').length).toBeGreaterThan(0);
    await act(async () => {
      answer({ data: [aMessage(1)], nextCursor: null });
      await Promise.resolve();
    });
    await settle();
    expect(view.getByRole('region', { name: 'Mentioned in' }).getAttribute('aria-busy')).toBeNull();
  });

  test('when chat fails its group says so with Try again and Projects stays, each its own', async () => {
    let calls = 0;
    const { view } = await show({
      recordMentions: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'Failed.'))
          : Promise.resolve({ data: [aMessage(1)], nextCursor: null });
      },
      itemMentions: () => Promise.resolve({ data: [aMention(1)], nextCursor: null }),
    });
    expect(view.getByRole('alert').textContent).toContain('Messages did not load');
    expect(
      within(view.getByRole('list', { name: 'In Projects' })).getAllByRole('link'),
    ).toHaveLength(1);
    fireEvent.click(view.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(view.queryByRole('alert')).toBeNull();
    expect(within(view.getByRole('list', { name: 'Messages' })).getAllByRole('link')).toHaveLength(
      1,
    );
  });

  test('where chat is not run there is no messages group and chat is never asked', async () => {
    const { view, asked } = await show(
      { itemMentions: () => Promise.resolve({ data: [aMention(1)], nextCursor: null }) },
      { session: projectsOnly() },
    );
    expect(asked.chat).toEqual([]);
    expect(view.queryByRole('list', { name: 'Messages' })).toBeNull();
    expect(view.getByRole('list', { name: 'In Projects' })).toBeTruthy();
    expect(view.getByText(NOTE)).toBeTruthy();
  });

  test('the item’s key is set apart in the excerpt, and a stranger’s words are text, never markup', async () => {
    const { view } = await show({
      itemMentions: () =>
        Promise.resolve({
          data: [aMention(1, { excerpt: '<b>x</b> bkz. WEB-12 ve WEB-120' })],
          nextCursor: null,
        }),
    });
    const keyed = view.container.querySelectorAll('[data-mention-key]');
    expect(Array.from(keyed).map((each) => each.textContent)).toEqual(['WEB-12']);
    expect(view.container.querySelector('b')).toBeNull();
    expect(view.container.textContent).toContain('<b>x</b>');
  });

  test('in Turkish the heading, the groups, the empty words and the fixed line are Turkish', async () => {
    const { view } = await show(
      {
        recordMentions: () => Promise.resolve({ data: [aMessage(1)], nextCursor: null }),
        itemMentions: () => Promise.resolve({ data: [aMention(1)], nextCursor: null }),
      },
      { locale: 'tr' },
    );
    expect(view.getByRole('region', { name: 'Anıldığı yerler' })).toBeTruthy();
    expect(view.getByRole('list', { name: 'Mesajlar' })).toBeTruthy();
    expect(view.getByRole('list', { name: 'Projeler’de' })).toBeTruthy();
    expect(view.getByText('Yalnızca açabileceğiniz yerler listelenir.')).toBeTruthy();
    const empty = await show({}, { locale: 'tr' });
    expect(empty.view.getByText('Henüz anılmamış')).toBeTruthy();
  });
});
