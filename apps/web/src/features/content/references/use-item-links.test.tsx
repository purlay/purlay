/**
 * What a pasted item's address is read as (D-393): only this workspace's on this site, and its key only once the server says
 * the author may see the item; nothing at all where projects is not offered.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { MeResponse, ReferencedItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { itemHref } from '../../../router/project-addresses';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import type { ItemLinks } from '../editing/rich-editor';
import { useItemLinks } from './use-item-links';

installDom();

const ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const item = (key: string | null): ReferencedItem => ({
  id: ID,
  key,
  title: 'Girişi düzelt',
  state: 'open',
  statusName: null,
  statusTone: null,
  statusGlyph: null,
  assigneeId: null,
  dueOn: null,
  projectId: null,
  projectName: null,
  archived: false,
});

const linksWith = async (
  referencedItems: Api['referencedItems'],
  modules: MeResponse['modules'] = ['chat', 'projects'],
): Promise<ItemLinks | undefined> => {
  const seen: { links?: ItemLinks | undefined } = {};
  const Probe = (): null => {
    seen.links = useItemLinks();
    return null;
  };
  await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <Probe />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules }),
        referencedItems,
      }),
    },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return seen.links;
};

const addressIn = (slug: string): string => `${window.location.origin}${itemHref(slug, ID)}`;

describe('a pasted item’s address', () => {
  test('of this workspace is the item, labelled by its key once the author may see it', async () => {
    const links = await linksWith(() => Promise.resolve([item('WEB-12')]));
    expect(links?.idOf(addressIn('acme'))).toBe(ID);
    expect(links?.idOf(addressIn('other'))).toBeNull();
    expect(await links?.labelOf(ID)).toBe('WEB-12');
  });

  test('is labelled by the word for an item when it has no key, and is nothing the author may not see or that fails', async () => {
    expect(await (await linksWith(() => Promise.resolve([item(null)])))?.labelOf(ID)).toBe('item');
    expect(await (await linksWith(() => Promise.resolve([])))?.labelOf(ID)).toBeNull();
    expect(
      await (
        await linksWith(() => Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down')))
      )?.labelOf(ID),
    ).toBeNull();
  });

  test('is read as nothing where projects is not offered', async () => {
    expect(await linksWith(() => Promise.resolve([]), ['chat'])).toBeUndefined();
  });
});
