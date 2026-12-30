/** New item from a template (D-516): the choice beside the window's title and in New item's menu, what it fills, and what is sent. */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { PlainRichSurface } from '../../../testing/plain-rich-surface';
import { personLeft } from '../../../lib/page-person';
import { person } from '../../../testing/user';
import { itemTemplatesServer, template } from '../testing/item-templates-server';
import {
  chooseTemplate as choose,
  newItemMenu as menuOf,
  newItemTitle as titleIn,
  newItemWindow as windowOf,
} from '../testing/new-item-window';
import {
  OTHER_PROJECT_ID,
  ROW,
  STAGE,
  clearToasts,
  id,
  item,
  leave,
  open,
  recordOf,
  settle,
  tallViewports,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';

installDom();
tallViewports();

const realEditor = await import('../../content/editing/rich-editor');
await mock.module('../../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../../content/editing/rich-editor', () => realEditor);
});
afterEach(async () => {
  await clearToasts();
  // A draft is kept for as long as the page is: the next test begins with none.
  personLeft();
});

const RELEASE = template(1, 'Sürüm', [
  { title: 'Sürüm çıkar', priority: 'high' },
  { title: 'Dalı kes' },
  { title: 'Yayınla' },
]);
const BUG = template(2, 'Hata kaydı', [{ title: 'Hata: ' }]);
const EPIC = template(3, 'Çeyrek', [{ title: 'Çeyrek', typeId: STAGE }], { contains: true });

describe('New item from a template', () => {
  test('is offered only where the project has one, and says how many sub-items each makes in both places', async () => {
    const none = await open({ over: itemTemplatesServer([]).api });
    const without = await windowOf(none);
    expect(within(without).queryByRole('button', { name: 'Use a template' })).toBeNull();
    await leave(none);

    const world = await open({ over: itemTemplatesServer([RELEASE, BUG]).api });
    const menu = await menuOf(world);
    const listed = within(menu).getByRole('group', { name: 'Templates' });
    expect(
      within(listed)
        .getAllByRole('menuitem')
        .map(({ textContent }) => textContent),
    ).toEqual(['Sürüm2 sub-items', 'Hata kaydı']);
    await expectNoAxeViolations(menu);
    await person().keyboard('{Escape}');
    const dialog = await windowOf(world);
    await person().click(within(dialog).getByRole('button', { name: 'Use a template' }));
    const choices = await world.view.findAllByRole('menuitemradio');
    expect(choices.map(({ textContent }) => textContent)).toEqual([
      'No template',
      'Sürüm2 sub-items',
      'Hata kaydı',
    ]);
    await expectNoAxeViolations(world.view.getByRole('menu'));
    await leave(world);
  });

  test('a template that makes what holds others is the gatekeeper’s alone', async () => {
    const world = await open({
      role: 'member',
      over: itemTemplatesServer([RELEASE, EPIC]).api,
    });
    const menu = await menuOf(world);
    const listed = within(menu).getByRole('group', { name: 'Templates' });
    expect(within(listed).getAllByRole('menuitem')).toHaveLength(1);
    await leave(world);
  });

  test('typing a template’s name finds it in both places', async () => {
    const world = await open({ over: itemTemplatesServer([RELEASE, BUG]).api });
    await menuOf(world);
    await person().keyboard('ha');
    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe('Hata kaydı');
    });
    await person().keyboard('{Escape}');
    const dialog = await windowOf(world);
    await person().click(within(dialog).getByRole('button', { name: 'Use a template' }));
    await person().keyboard('ha');
    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe('Hata kaydı');
    });
    await leave(world);
  });

  test('chosen in the menu, the window opens filled; made as it stands, only its id is sent, and the sub-items are said', async () => {
    const server = itemTemplatesServer([RELEASE, BUG]);
    const world = await open({ over: server.api });
    const menu = await menuOf(world);
    await person().click(within(menu).getByRole('menuitem', { name: 'Sürüm' }));
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await waitFor(() => {
      expect(titleIn(dialog).value).toBe('Sürüm çıkar');
    });
    expect(within(dialog).getByRole('button', { name: 'Template: Sürüm' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Priority: High' })).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(server.used).toHaveLength(1);
    expect(server.used[0]?.templateId).toBe(RELEASE.id);
    // Only the item's own id, and the current stage it goes in as any new item does.
    expect(Object.keys(server.used[0]?.input ?? {}).toSorted()).toEqual(['id', 'parentId']);
    expect(world.view.getByText('IZM-60 and 2 sub-items added')).toBeDefined();
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('says politely that the fields were filled, and under the title what else it brings', async () => {
    const world = await open({ over: itemTemplatesServer([RELEASE, BUG]).api });
    const dialog = await windowOf(world);
    const said = (): string =>
      within(dialog)
        .getAllByRole('status')
        .map(({ textContent }) => textContent)
        .join('|');
    expect(said()).not.toContain('Sürüm');
    await choose(world, dialog, 'Sürüm');
    expect(said()).toContain('The fields are filled from “Sürüm”.');
    expect(said()).toContain('Also from the template: 2 sub-items');
    expectFocusOn(within(dialog).getByRole('button', { name: 'Template: Sürüm' }));
    await expectNoAxeViolations(dialog);
    await choose(world, dialog, 'No template');
    expect(said()).toContain('The template was taken out.');
    expect(titleIn(dialog).value).toBe('');
    await leave(world);
  });

  test('another one replaces what nobody wrote; the title typed and the parent chosen stay', async () => {
    const server = itemTemplatesServer([RELEASE, BUG]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await person().click(within(dialog).getByRole('button', { name: 'Under: Hazırlık' }));
    await person().click(await world.view.findByRole('option', { name: /Plan/ }));
    await person().type(titleIn(dialog), 'Benim başlığım');
    await choose(world, dialog, 'Sürüm');
    expect(titleIn(dialog).value).toBe('Benim başlığım');
    expect(within(dialog).getByRole('button', { name: 'Priority: High' })).toBeDefined();
    await choose(world, dialog, 'Hata kaydı');
    expect(titleIn(dialog).value).toBe('Benim başlığım');
    expect(within(dialog).queryByRole('button', { name: 'Priority: High' })).toBeNull();
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(server.used[0]?.input).toMatchObject({ title: 'Benim başlığım', parentId: id(1) });
    await leave(world);
  });

  test('sent again after a lost answer, it is under the same id, so it is made once', async () => {
    const server = itemTemplatesServer([RELEASE], (call, times) =>
      call === 'makeFromItemTemplate' && times === 1 ? new TypeError('Failed to fetch') : null,
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(titleIn(dialog).value).toBe('Sürüm çıkar');
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(server.used).toHaveLength(2);
    expect(server.used[1]?.input.id).toBe(server.used[0]?.input.id ?? '');
    await leave(world);
  });

  test('sent again when what the lost press made is in the trash by now, it is made anew by the same press', async () => {
    const server = itemTemplatesServer([RELEASE], (call, times) => {
      if (call !== 'makeFromItemTemplate') return null;
      if (times === 1) return new TypeError('Failed to fetch');
      return times === 2 ? new ApiError(409, 'WORK_ITEM_ID_REUSED', 'taken') : null;
    });
    const world = await open({
      over: {
        ...server.api,
        workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
      },
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    for (let press = 0; press < 2; press++) {
      await person().click(within(dialog).getByRole('button', { name: 'Create' }));
      await settle();
    }
    const [lost, taken, made] = server.used.map(({ input }) => input.id);
    expect(server.used).toHaveLength(3);
    expect(taken).toBe(lost ?? '');
    expect(made).not.toBe(lost ?? '');
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    await leave(world);
  });

  test('sent again when somebody has moved what the lost press made, it is found there and not made anew', async () => {
    const server = itemTemplatesServer([RELEASE], (call, times) => {
      if (call !== 'makeFromItemTemplate') return null;
      return times === 1
        ? new TypeError('Failed to fetch')
        : new ApiError(409, 'WORK_ITEM_ID_REUSED', 'taken');
    });
    let reads = 0;
    const world = await open({
      over: {
        ...server.api,
        workItem: () => {
          reads += 1;
          return reads === 1
            ? Promise.reject(new TypeError('Failed to fetch'))
            : Promise.resolve(
                recordOf(item(60, { title: 'Sürüm çıkar', projectId: null })),
              );
        },
      },
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    // Lost; refused, and not known whether the item is there; refused, and it is.
    for (let press = 0; press < 3; press++) {
      expect(titleIn(dialog).value).toBe('Sürüm çıkar');
      await person().click(within(dialog).getByRole('button', { name: 'Create' }));
      await settle();
    }
    expect(new Set(server.used.map(({ input }) => input.id)).size).toBe(1);
    expect(server.used).toHaveLength(3);
    expect(world.view.getByText(/^“Sürüm çıkar” added/)).toBeDefined();
    await leave(world);
  });

  test('Create and add another starts from the template again, under an id of its own', async () => {
    const server = itemTemplatesServer([RELEASE]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    const again = within(dialog).getByRole('button', { name: 'Create and add another' });
    await person().click(again);
    await settle();
    await settleHold();
    expect(titleIn(dialog).value).toBe('Sürüm çıkar');
    await person().click(again);
    await settle();
    expect(new Set(server.used.map(({ input }) => input.id)).size).toBe(2);
    await leave(world);
  });

  test('another project takes the template out with what it filled, and leaves the title typed', async () => {
    const world = await open({
      over: {
        ...itemTemplatesServer([RELEASE]).api,
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...ROW, projectId: OTHER_PROJECT_ID, name: 'Depo taşınması' }],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
      },
    });
    const dialog = await windowOf(world);
    await person().type(titleIn(dialog), 'Benimki');
    await choose(world, dialog, 'Sürüm');
    await person().click(within(dialog).getByRole('button', { name: /^Project: / }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Depo taşınması' }));
    await settle();
    expect(titleIn(dialog).value).toBe('Benimki');
    expect(within(dialog).queryByRole('button', { name: 'Template: Sürüm' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Priority: High' })).toBeNull();
    await leave(world);
  });

  test('one deleted meanwhile is said, and New item goes on without it', async () => {
    const server = itemTemplatesServer([RELEASE, BUG]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await person().type(titleIn(dialog), 'Yarım');
    server.elsewhere((templates) => templates.filter(({ id: each }) => each !== BUG.id));
    await choose(world, dialog, 'Hata kaydı');
    expect(
      within(dialog).getByText('This template was deleted. Choose another, or none.'),
    ).toBeDefined();
    expect(titleIn(dialog).value).toBe('Yarım');
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Yarım' });
    expect(server.used).toHaveLength(0);
    await leave(world);
  });

  test('the last one chosen fills the window, whichever is read first', async () => {
    const server = itemTemplatesServer([RELEASE, BUG]);
    let late: (() => void) | undefined;
    const world = await open({
      over: {
        ...server.api,
        itemTemplate: async (workspaceId, projectId, templateId) => {
          if (templateId === RELEASE.id)
            await new Promise<void>((resolve) => {
              late = resolve;
            });
          return await server.api.itemTemplate(workspaceId, projectId, templateId);
        },
      },
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    // Nothing is made while one is being read.
    expect(within(dialog).getByRole('button', { name: 'Create' })).toHaveProperty('disabled', true);
    await choose(world, dialog, 'Hata kaydı');
    late?.();
    await settle();
    expect(titleIn(dialog).value).toBe('Hata: ');
    await leave(world);
  });

  test('templates that could not be read leave New item as it is without them', async () => {
    const world = await open({
      over: itemTemplatesServer([RELEASE], () => new ApiError(500, 'INTERNAL', 'no')).api,
    });
    const dialog = await windowOf(world);
    expect(within(dialog).queryByRole('button', { name: 'Use a template' })).toBeNull();
    await person().type(titleIn(dialog), 'Sade{Enter}');
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Sade' });
    await leave(world);
  });

  test('what the project no longer has is said once it is made', async () => {
    const world = await open({
      over: itemTemplatesServer([{ ...RELEASE, left: [{ kind: 'label', count: 1 }] }]).api,
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    await world.view.findByText(/no longer has them: 1 label\./);
    expect(world.view.getByText('IZM-60 and 2 sub-items added')).toBeDefined();
    await leave(world);
  });
});

describe('A due day before the template’s start', () => {
  test('is said under Due with the day, and nothing is sent until it is that day or later', async () => {
    const later = template(4, 'Gecikmeli', [
      { title: 'Sonra', startOffsetDays: 20_000, dueOffsetDays: 20_001 },
    ]);
    const server = itemTemplatesServer([later]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Gecikmeli');
    expect(within(dialog).queryByText(/The template starts this on/)).toBeNull();
    await person().click(within(dialog).getByRole('button', { name: /^Due: / }));
    await person().click(await world.view.findByRole('button', { name: /^Today/ }));
    await settle();
    const said = within(dialog).getByText(
      /^The template starts this on .+\. Choose that day or later\.$/,
    );
    const due = within(dialog).getByRole('button', { name: /^Due: / });
    expect(due.getAttribute('aria-describedby')).toBe(said.id);
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(server.used).toHaveLength(0);
    expectFocusOn(due);
    await leave(world);
  });
});
