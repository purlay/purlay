/** A template changed in the Templates window (D-516): what is saved, what is said, and what is kept until it is (D-520). */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { WORK_ITEM_BODY_MAX, type ItemTemplate } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { PlainRichSurface } from '../../../testing/plain-rich-surface';
import { person } from '../../../testing/user';
import { itemTemplatesServer, template } from '../testing/item-templates-server';
import {
  DOING,
  STAGE,
  clearToasts,
  id,
  leave,
  settle,
  tallViewports,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';
import { EDIT_TEMPLATE } from './template-fields';
import {
  actOnTemplate as actOn,
  editTemplate as editOf,
  openedOnTemplates as opened,
  saveTemplate as save,
  templateNames as names,
  templatesOf as listOf,
} from '../testing/templates-window';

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
  personLeft();
});

const RELEASE = template(1, 'Sürüm', [
  { title: 'Sürüm çıkar', dueOffsetDays: 5, priority: 'high' },
  { title: 'Dalı kes' },
  { title: 'Etiketle', parentKey: 'n2' },
]);
const BUG = template(2, 'Hata kaydı', [{ title: 'Hata: ' }]);
const EPIC = template(3, 'Çeyrek', [{ title: 'Çeyrek', typeId: STAGE }], { contains: true });
const ALL: readonly ItemTemplate[] = [RELEASE, BUG, EPIC];

/** Nothing written in a template that was deleted is kept: it could come back to nobody. */
const expectWordsGone = (): void => {
  expect(EDIT_TEMPLATE.words.read(IDS.me, RELEASE.id)).toBeUndefined();
};

/** When somebody else changed it. */
const THEIRS = '2026-12-01T10:00:00.000Z';

const nameIn = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Template name' });
const titleIn = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' });
const underIn = (dialog: HTMLElement, place: number): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', {
    name: `Title of sub-item ${String(place)}`,
  });
const write = async (field: HTMLInputElement, words: string): Promise<void> => {
  await person().clear(field);
  await person().type(field, words);
};
const describedBy = (field: HTMLElement): string =>
  document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent ?? '';

describe('a template changed', () => {
  test('its name, item and sub-items are saved over what was read, and the list is back', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Edit template' }));
    await expectNoAxeViolations(dialog);
    const name = within(dialog).getByRole('textbox', { name: 'Template name' });
    await person().clear(name);
    await person().type(name, 'Sürüm 2');
    await person().type(within(dialog).getByRole('textbox', { name: 'Title of sub-item 2' }), 'n');
    const due = within(dialog).getByRole('textbox', { name: /^Due/ });
    await person().clear(due);
    expect(within(dialog).getByText('No date')).toBeDefined();
    await person().type(due, 'x99999');
    await save(dialog);
    expect(server.changed).toHaveLength(1);
    const [sent] = server.changed;
    expect(sent).toMatchObject({ name: 'Sürüm 2', expectedUpdatedAt: RELEASE.updatedAt });
    expect(sent?.definition?.items.map(({ title }) => title)).toEqual([
      'Sürüm çıkar',
      'Dalı kes',
      'Etiketlen',
    ]);
    expect(sent?.definition?.items[0]?.dueOffsetDays).toBe(36_500);
    await settleHold();
    const list = await world.view.findByRole('dialog', { name: 'Item templates' });
    expect(names(list)[0]).toBe('Sürüm 2');
    await leave(world);
  });

  test('the item’s own fields are chosen as in New item, and saved', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    const pick = async (field: string, choice: string): Promise<void> => {
      await person().click(within(dialog).getByRole('button', { name: field }));
      await person().click(await world.view.findByRole('menuitemradio', { name: choice }));
      await settle();
    };
    await pick('Status: To do', 'In progress');
    await pick('Priority: High', 'Low');
    await pick('Type: Task', 'Task');
    await person().click(within(dialog).getByRole('button', { name: 'Assignee: Nobody' }));
    await person().click(await world.view.findByRole('option', { name: /Ayşe Yılmaz/ }));
    await settle();
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    await person().type(title, ' {{x}');
    // Reached, the field makes its editor there.
    const standIn = dialog.querySelector<HTMLElement>('[data-description-stand-in]');
    if (standIn !== null) fireEvent.focus(standIn);
    const body = await waitFor(() => {
      const found = dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]');
      if (found === null) throw new Error('no description');
      return found;
    });
    await person().click(body);
    fireEvent.change(body, { target: { value: 'x'.repeat(WORK_ITEM_BODY_MAX + 1) } });
    await settle();
    await save(dialog);
    expect(server.changed).toHaveLength(0);
    expect(within(dialog).getByText(/^The details are at most/)).toBeDefined();
    fireEvent.change(body, { target: { value: 'Önce dalı kes' } });
    await settle();
    await save(dialog);
    expect(server.changed[0]?.definition?.items[0]).toMatchObject({
      title: 'Sürüm çıkar {x}',
      priority: 'low',
      statusId: DOING,
      body: 'Önce dalı kes',
      assigneeId: IDS.alice,
      bodyFormat: 'markdown',
    });
    await leave(world);
  });

  test('a save that fails keeps what was typed, and says why', async () => {
    let refusing = true;
    const server = itemTemplatesServer(ALL, (call) =>
      call === 'updateItemTemplate' && refusing ? new TypeError('Failed to fetch') : null,
    );
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    const name = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Template name' });
    await person().type(name, ' 2');
    await save(dialog);
    expect(name.value).toBe('Sürüm 2');
    expect(within(dialog).getByText(/^The template wasn’t changed\./)).toBeDefined();
    refusing = false;
    await save(dialog);
    expect(server.now()[0]?.name).toBe('Sürüm 2');
    await leave(world);
  });

  test('changed by somebody and not read again, it is not saved over them, and that is said', async () => {
    const server = itemTemplatesServer(ALL, (call, times) =>
      call === 'itemTemplate' && times > 1 ? new ApiError(500, 'INTERNAL', 'no') : null,
    );
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    const name = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Template name' });
    await person().type(name, ' 2');
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id ? { ...each, updatedAt: '2026-12-01T10:00:00.000Z' } : each,
      ),
    );
    await save(dialog);
    expect(within(dialog).getByText(/and yours was not saved/)).toBeDefined();
    await save(dialog);
    expect(within(dialog).getByText(/and yours was not saved/)).toBeDefined();
    expect(name.value).toBe('Sürüm 2');
    expect(server.now()[0]?.name).toBe('Sürüm');
    await leave(world);
  });

  test('its name alone sends its name alone', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(nameIn(dialog), 'Yayın');
    await save(dialog);
    expect(server.changed).toEqual([{ name: 'Yayın', expectedUpdatedAt: RELEASE.updatedAt }]);
    await leave(world);
  });

  test('a missing name or title is said by its field at the press, which goes there; nothing is sent', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    const under = underIn(dialog, 1);
    await person().clear(under);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await save(dialog);
    await waitFor(() => {
      expectFocusOn(under);
    });
    expect(describedBy(under)).toMatch(/title/i);
    await person().type(under, 'Dalı kes');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await person().clear(titleIn(dialog));
    await person().clear(nameIn(dialog));
    await save(dialog);
    await waitFor(() => {
      expectFocusOn(nameIn(dialog));
    });
    expect(describedBy(nameIn(dialog))).toContain('Give the template a name.');
    expect(describedBy(titleIn(dialog))).toMatch(/title/i);
    expect(server.changed).toHaveLength(0);
    await leave(world);
  });

  test('a name taken meanwhile is said by the name', async () => {
    const server = itemTemplatesServer(ALL, (call) =>
      call === 'updateItemTemplate' ? new ApiError(409, 'ITEM_TEMPLATE_NAME_TAKEN', 'no') : null,
    );
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await person().type(nameIn(dialog), ' 2');
    await save(dialog);
    expect(describedBy(nameIn(dialog))).toContain('already has a template with this name');
    await person().type(nameIn(dialog), '1');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await leave(world);
  });

  test('offers the types of its own kind and the open statuses alone', async () => {
    const { world } = await opened(itemTemplatesServer(ALL));
    const choices = async (dialog: HTMLElement, field: RegExp): Promise<readonly string[]> => {
      await person().click(within(dialog).getByRole('button', { name: field }));
      const found = (await world.view.findAllByRole('menuitemradio')).map(
        (each) => each.textContent,
      );
      await person().keyboard('{Escape}');
      await settle();
      return found;
    };
    const task = await editOf(world, 'Sürüm');
    expect(await choices(task, /^Type: /)).toEqual(['Task']);
    expect(await choices(task, /^Status: /)).toEqual(['To do', 'In progress']);
    await person().click(within(task).getByRole('button', { name: 'All templates' }));
    expect(await choices(await editOf(world, 'Çeyrek'), /^Type: /)).toEqual(['Stage']);
    await leave(world);
  });

  test('says what else its item has, and what the project no longer has', async () => {
    const worn = template(
      5,
      'Eksikli',
      [{ labelIds: [id(1), id(2)], estimateMinutes: 90, startOffsetDays: 1 }],
      {
        left: [
          { kind: 'type', count: 1 },
          { kind: 'status', count: 1 },
          { kind: 'person', count: 1 },
        ],
      },
    );
    const { world } = await opened(itemTemplatesServer([worn, BUG]));
    const dialog = await editOf(world, 'Eksikli');
    expect(
      within(dialog).getByText(/^Also in this template: 2 labels and .*estimate/),
    ).toBeDefined();
    expect(
      within(dialog).getByText(
        'Left out, as the project no longer has them: 1 type, 1 status, and 1 person.',
      ),
    ).toBeDefined();
    // What stands in their place is what a use of it makes.
    expect(within(dialog).getByRole('button', { name: 'Status: To do' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Assignee: Nobody' })).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    const plain = await editOf(world, 'Hata kaydı');
    expect(within(plain).queryByText(/^(?:Also in this template|Left out)/)).toBeNull();
    await leave(world);
  });
});

describe('its days', () => {
  test('a due day before its start is said by the two of them at the press, and either is a way out', async () => {
    const starting = template(5, 'Başlayan', [{ startOffsetDays: 5, dueOffsetDays: 9 }]);
    const server = itemTemplatesServer([starting, BUG]);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Başlayan');
    const day = (name: string): HTMLInputElement =>
      within(dialog).getByRole<HTMLInputElement>('textbox', {
        name: `${name}: days after it is used`,
      });
    await write(day('Due'), '2');
    expect(describedBy(day('Due'))).toBe('');
    await save(dialog);
    expect(server.changed).toHaveLength(0);
    expect(describedBy(day('Due'))).toContain('The start can’t be after the due date.');
    await waitFor(() => {
      expectFocusOn(day('Start'));
    });
    await write(day('Start'), '1');
    expect(day('Due').getAttribute('aria-invalid')).toBeNull();
    await person().clear(day('Start'));
    await save(dialog);
    const sent = server.changed[0]?.definition?.items[0];
    expect(sent?.dueOffsetDays).toBe(2);
    expect(sent).not.toHaveProperty('startOffsetDays');
    await settleHold();
    // Without one there is no field for it, as in New item.
    const plain = await editOf(world, 'Hata kaydı');
    expect(within(plain).queryByRole('textbox', { name: /^Start/ })).toBeNull();
    await leave(world);
  });
});

describe('its description', () => {
  const bodyOf = async (dialog: HTMLElement): Promise<HTMLTextAreaElement> => {
    const standIn = dialog.querySelector<HTMLElement>('[data-description-stand-in]');
    if (standIn !== null) fireEvent.focus(standIn);
    return await waitFor(() => {
      const found = dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]');
      if (found === null) throw new Error('no description');
      return found;
    });
  };

  test('written as plain words stays plain where the editor cannot hold them', async () => {
    const words = 'Adımlar:\n    1_kes_2 *değil*\n# kural';
    const plain = template(5, 'Düz', [{ body: words, bodyFormat: 'plain' }]);
    const server = itemTemplatesServer([plain]);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Düz');
    fireEvent.change(await bodyOf(dialog), { target: { value: `${words} x` } });
    await settle();
    await save(dialog);
    expect(server.changed[0]?.definition?.items[0]).toMatchObject({
      body: `${words} x`,
      bodyFormat: 'plain',
    });
    await leave(world);
  });

  test('is drawn anew once cleared or read again, and not by the person’s own save', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    const first = await bodyOf(dialog);
    fireEvent.change(first, { target: { value: 'Benim' } });
    await settle();
    await person().click(within(dialog).queryByRole('button', { name: 'Clear' }) ?? first);
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    const again = await editOf(world, 'Sürüm');
    const back = await bodyOf(again);
    expect(back.value).toBe('Benim');
    await person().click(within(again).getByRole('button', { name: 'Clear' }));
    expect(back.isConnected).toBe(false);
    const cleared = await bodyOf(again);
    expect(cleared.value).toBe('');

    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id
          ? { ...template(1, 'Sürüm', [{ body: 'Onların' }]), updatedAt: THEIRS }
          : each,
      ),
    );
    await person().type(nameIn(again), ' 2');
    await save(again);
    expect(cleared.isConnected).toBe(false);
    const theirs = await bodyOf(again);
    expect(theirs.value).toBe('Onların');

    fireEvent.change(theirs, { target: { value: 'Onların ve benim' } });
    await settle();
    await save(again);
    // Written on before the list comes back: the same field, still open.
    fireEvent.change(theirs, { target: { value: 'Onların ve benim, sürüyor' } });
    await settleHold();
    expect(theirs.isConnected).toBe(true);
    expect(theirs.value).toBe('Onların ve benim, sürüyor');
    await leave(world);
  });
});

describe('what is written and not saved', () => {
  test('comes back whichever way it was left, sub-items in their places, and Clear lets it go', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 2), 'Etiketi at');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await person().keyboard('{Escape}');
    await settle();
    // No question: nothing is lost.
    expect(world.view.queryByRole('dialog')).toBeNull();

    await listOf(world);
    const again = await editOf(world, 'Sürüm');
    expect(within(again).getByText('The draft you closed is back')).toBeDefined();
    expect([underIn(again, 1).value, underIn(again, 2).value]).toEqual(['Dalı ayır', 'Etiketi at']);
    await person().click(within(again).getByRole('button', { name: 'All templates' }));
    const other = await editOf(world, 'Hata kaydı');
    expect(within(other).queryByText('The draft you closed is back')).toBeNull();
    await person().click(within(other).getByRole('button', { name: 'All templates' }));

    const third = await editOf(world, 'Sürüm');
    await person().click(within(third).getByRole('button', { name: 'Clear' }));
    expect([underIn(third, 1).value, underIn(third, 2).value]).toEqual(['Dalı kes', 'Etiketle']);
    expectFocusOn(nameIn(third));
    await leave(world);
  });

  test('is ended by a save, and is nobody else’s', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await save(dialog);
    await settleHold();
    const saved = await editOf(world, 'Sürüm');
    expect(within(saved).queryByText('The draft you closed is back')).toBeNull();
    expect(underIn(saved, 1).value).toBe('Dalı ayır');

    await write(underIn(saved, 1), 'Bir başkasının');
    // They leave the page, and another person signs in.
    act(personLeft);
    await person().click(within(saved).getByRole('button', { name: 'All templates' }));
    expect(underIn(await editOf(world, 'Sürüm'), 1).value).toBe('Dalı ayır');
    await leave(world);
  });

  test('stays when it was written while a save was on its way, laid on what was saved', async () => {
    const server = itemTemplatesServer(ALL);
    let arrive = (): void => undefined;
    const onItsWay = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const { world } = await opened(server, {
      over: {
        ...server.api,
        updateItemTemplate: async (...sent) => {
          await onItsWay;
          return await server.api.updateItemTemplate(...sent);
        },
      },
    });
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await save(dialog);
    await write(underIn(dialog, 2), 'Etiketi at');
    arrive();
    await settle();
    await settleHold();
    // They are still writing: the list does not come over it.
    expect(underIn(dialog, 2).value).toBe('Etiketi at');
    expect(underIn(dialog, 2).isConnected).toBe(true);
    expect(server.now()[0]?.definition.items.map(({ title }) => title)).toEqual([
      'Sürüm çıkar',
      'Dalı ayır',
      'Etiketle',
    ]);
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    const again = await editOf(world, 'Sürüm');
    expect([underIn(again, 1).value, underIn(again, 2).value]).toEqual(['Dalı ayır', 'Etiketi at']);
    await leave(world);
  });

  test('says what somebody else changed under it when it is opened again, and keeps what they changed beside it', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await person().type(titleIn(dialog), ' 2');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id
          ? {
              ...template(1, 'Onların', [
                { title: 'Onların başlığı', priority: 'low' },
                { title: 'Dalı kes' },
                { title: 'Onların alt işi', parentKey: 'n2' },
              ]),
              updatedAt: THEIRS,
            }
          : each,
      ),
    );
    const again = await editOf(world, 'Sürüm');
    expect(
      within(again).getByText(/Changed meanwhile: Title\. Saving puts yours in its place\./),
    ).toBeDefined();
    expect(
      within(again).getByText(/Changed meanwhile: Sub-items\. Saving adds yours|adds your changes/),
    ).toBeDefined();
    expect(nameIn(again).value).toBe('Onların');
    expect(titleIn(again).value).toBe('Sürüm çıkar 2');
    expect([underIn(again, 1).value, underIn(again, 2).value]).toEqual([
      'Dalı ayır',
      'Onların alt işi',
    ]);
    await save(again);
    expect(server.changed.at(-1)?.name).toBeUndefined();
    expect(server.now()[0]?.name).toBe('Onların');
    expect(server.now()[0]?.definition.items[0]?.priority).toBe('low');
    expect(server.now()[0]?.definition.items.map(({ title }) => title)).toEqual([
      'Sürüm çıkar 2',
      'Dalı ayır',
      'Onların alt işi',
    ]);
    await leave(world);
  });

  test('is never put on another sub-item that stands where its own stood', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı kes ve gönder');
    await write(underIn(dialog, 2), 'Etiketi at');
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    // Replaced with another item: the same places, and one of the two is another thing.
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id
          ? {
              ...template(1, 'Sürüm', [
                { title: 'Müşteri' },
                { title: 'Sözleşme gönder' },
                { title: 'Etiketle', parentKey: 'n2' },
              ]),
              updatedAt: THEIRS,
            }
          : each,
      ),
    );
    const again = await editOf(world, 'Sürüm');
    const homeless = 'This template no longer has the sub-items you renamed: Dalı kes ve gönder';
    expect(within(again).getByText(homeless)).toBeDefined();
    expect([underIn(again, 1).value, underIn(again, 2).value]).toEqual([
      'Sözleşme gönder',
      'Etiketi at',
    ]);
    // Writing on does not take them away.
    await write(underIn(again, 1), 'Sözleşmeyi gönder');
    expect(within(again).getByText(homeless)).toBeDefined();
    await save(again);
    expect(server.now()[0]?.definition.items.map(({ title }) => title)).toEqual([
      'Müşteri',
      'Sözleşmeyi gönder',
      'Etiketi at',
    ]);
    await leave(world);
  });

  test('with nothing left to put it on, it can be cleared, and nothing of it is sent', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id
          ? { ...template(1, 'Sürüm', [{}, { title: 'Sözleşme' }]), updatedAt: THEIRS }
          : each,
      ),
    );
    const again = await editOf(world, 'Sürüm');
    expect(within(again).getByText(/^This template no longer has/)).toBeDefined();
    expect(within(again).queryByText(/adds yours|adds your change/)).toBeNull();
    await person().type(nameIn(again), ' 2');
    await save(again);
    expect(server.changed).toEqual([{ name: 'Sürüm 2', expectedUpdatedAt: THEIRS }]);
    await leave(world);
  });

  test('for a sub-item the template no longer has is shown, not dropped unsaid', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 2), 'Etiketi at');
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id ? { ...template(1, 'Sürüm'), updatedAt: THEIRS } : each,
      ),
    );
    const again = await editOf(world, 'Sürüm');
    expect(
      within(again).getByText('This template no longer has the sub-items you renamed: Etiketi at'),
    ).toBeDefined();
    await leave(world);
  });

  test('to a template somebody deleted is said as it is opened, and the list has it no more', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await person().type(nameIn(dialog), ' 2');
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    expect(EDIT_TEMPLATE.words.read(IDS.me, RELEASE.id)).toBeDefined();
    server.elsewhere(() => [BUG]);
    await actOn(world, 'Sürüm', 'Edit…');
    expect(world.view.queryByRole('dialog', { name: 'Edit template' })).toBeNull();
    expect(world.view.getByText('This template was deleted.')).toBeDefined();
    expect(names(world.view.getByRole('dialog', { name: 'Item templates' }))).toEqual([
      'Hata kaydı',
    ]);
    expectWordsGone();
    await leave(world);
  });
});

describe('a save whose answer was lost', () => {
  test('is the person’s own, not somebody else’s, and what they wrote since goes over it', async () => {
    const server = itemTemplatesServer(ALL);
    let lost = false;
    const { world } = await opened(server, {
      over: {
        ...server.api,
        updateItemTemplate: async (...sent) => {
          const answer = await server.api.updateItemTemplate(...sent);
          if (lost) return answer;
          lost = true;
          throw new TypeError('Failed to fetch');
        },
      },
    });
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı ayır');
    await save(dialog);
    expect(within(dialog).getByRole('alert')).toBeDefined();
    await write(underIn(dialog, 2), 'Etiketi at');
    await save(dialog);
    expect(within(dialog).queryByText(/Somebody else/)).toBeNull();
    expect(server.now()[0]?.definition.items.map(({ title }) => title)).toEqual([
      'Sürüm çıkar',
      'Dalı ayır',
      'Etiketi at',
    ]);
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'Edit template' })).toBeNull();
    await leave(world);
  });
});

describe('somebody else’s change while one is edited', () => {
  test('is said and shown, theirs is kept where this person wrote nothing, and saving again sends', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await write(underIn(dialog, 1), 'Dalı ayır');
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id ? { ...each, name: 'Onların', updatedAt: THEIRS } : each,
      ),
    );
    await save(dialog);
    expect(within(dialog).getByText(/and what they changed is shown/)).toBeDefined();
    // The words ask for a save, so the button offers one, and still does while they write on.
    const offered = (): string | null | undefined =>
      within(dialog).getByRole('button', { name: 'Save template' }).querySelector('[data-on]')
        ?.textContent;
    expect(offered()).toBe('Save template');
    await person().type(underIn(dialog, 1), '!');
    expect(offered()).toBe('Save template');
    await person().type(underIn(dialog, 1), '{Backspace}');
    expect(nameIn(dialog).value).toBe('Onların');
    expect(underIn(dialog, 1).value).toBe('Dalı ayır');
    await save(dialog);
    expect(server.changed.at(-1)).toMatchObject({ expectedUpdatedAt: THEIRS });
    expect(server.now()[0]?.name).toBe('Onların');
    expect(server.now()[0]?.definition.items[1]?.title).toBe('Dalı ayır');
    await leave(world);
  });

  test('a delete is said, what was written stays to be copied, and there is no Save to press again', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await editOf(world, 'Sürüm');
    await person().type(nameIn(dialog), ' 2');
    server.elsewhere(() => [BUG]);
    await save(dialog);
    expect(within(dialog).getByText(/^Somebody deleted this template meanwhile\./)).toBeDefined();
    expect(nameIn(dialog).value).toBe('Sürüm 2');
    expect(within(dialog).queryByRole('button', { name: 'Save template' })).toBeNull();
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Edit template' }));
    await person().click(within(dialog).getByRole('button', { name: 'All templates' }));
    expect(names(await world.view.findByRole('dialog', { name: 'Item templates' }))).toEqual([
      'Hata kaydı',
    ]);
    expectWordsGone();
    await leave(world);
  });
});

describe('Cancel', () => {
  test('goes back to the list and lets go of what was written, where All templates keeps it', async () => {
    const server = itemTemplatesServer(ALL);
    const { world, dialog } = await opened(server);
    const first = await editOf(world, 'Sürüm');
    await write(nameIn(first), 'Yarım');
    await person().click(within(first).getByRole('button', { name: 'All templates' }));
    const kept = await editOf(world, 'Sürüm');
    expect(nameIn(kept).value).toBe('Yarım');
    await person().click(within(kept).getByRole('button', { name: 'Cancel' }));
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    expectFocusOn(world.view.getByRole('button', { name: 'Actions for “Sürüm”' }));
    expectWordsGone();
    expect(nameIn(await editOf(world, 'Sürüm')).value).toBe('Sürüm');
    expect(server.changed).toHaveLength(0);
    await leave(world);
  });
});
