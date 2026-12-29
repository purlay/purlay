/**
 * A finish refused over an open blocker (plan G2.5, G2.6, D-378, G2 design §3.4): the status moves back, and a toast and a line
 * under the row say why. A member reads who may finish it anyway and can open the blocker; the project's lead, an owner or an
 * admin is offered Finish anyway…, whose dialog asks a reason of 1 to 500 characters and sends it with the finish.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { UpdateWorkItemRequest } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { personLeft } from '../../lib/page-person';
import {
  DONE,
  blockedRefusal,
  blocksLink,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  item,
  rowOf,
  settle,
  tallViewports,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  personLeft();
});

const RAF = id(6);
const TADILAT = id(4);
const blocker = {
  id: TADILAT,
  key: 'IZM-4',
  title: 'Tadilat firması seçimi',
  projectId: null,
  archived: false,
};

const finishRaf = async (world: Awaited<ReturnType<typeof open>>): Promise<void> => {
  await person().click(
    within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of Raf montajı/ }),
  );
  await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
  await settle();
  fireEvent.animationEnd(must(rowOf(world, 'Raf montajı').firstElementChild));
};

describe('a finish refused over an open blocker', () => {
  test('a member reads why and who may under the row, can open the blocker, and is offered no Finish anyway', async () => {
    const world = await open({
      role: 'member',
      links: [blocksLink(1, TADILAT, RAF)],
      over: { updateWorkItem: () => Promise.reject(blockedRefusal([blocker], 1, false)) },
    });
    await finishRaf(world);
    const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
    expect(line.textContent).toContain('can’t be done yet: something it waits on is still open.');
    expect(line.textContent).toContain(
      'Only the project’s lead, an owner or an admin can finish it anyway.',
    );
    expect(within(line).queryByRole('button', { name: 'Finish anyway…' })).toBeNull();
    await person().click(within(line).getByRole('button', { name: 'Open IZM-4' }));
    await waitFor(() => {
      expect(world.here()).toContain(`item=${TADILAT}`);
    });
    await leave(world);
  });

  test('a reason left by accident is there again, and gone once it is cancelled (#2483)', async () => {
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF)],
      over: { updateWorkItem: () => Promise.reject(blockedRefusal([blocker], 1, true)) },
    });
    await finishRaf(world);
    const ask = async (): Promise<{ dialog: HTMLElement; reason: HTMLTextAreaElement }> => {
      const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
      await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
      const dialog = await world.view.findByRole('dialog', { name: /anyway\?$/ });
      return {
        dialog,
        reason: within(dialog).getByRole<HTMLTextAreaElement>('textbox', {
          name: /Why it can finish now/,
        }),
      };
    };
    const first = await ask();
    fireEvent.change(first.reason, { target: { value: 'Sözlü onay var' } });
    fireEvent.keyDown(first.reason, { key: 'Escape' });
    await settle();
    const again = await ask();
    expect(again.reason.value).toBe('Sözlü onay var');
    expect(within(again.dialog).getByText('The draft you closed is back')).toBeDefined();
    await person().click(within(again.dialog).getByRole('button', { name: 'Cancel' }));
    const cancelled = await ask();
    expect(cancelled.reason.value).toBe('');
    fireEvent.change(cancelled.reason, { target: { value: 'Başka' } });
    fireEvent.keyDown(cancelled.reason, { key: 'Escape' });
    await settle();
    const last = await ask();
    await person().click(within(last.dialog).getByRole('button', { name: 'Clear' }));
    expect(last.reason.value).toBe('');
    expect(document.activeElement === last.reason).toBe(true);
    expect(within(last.dialog).queryByText('The draft you closed is back')).toBeNull();
    await leave(world);
  });

  test('the lead finishes it anyway with a reason: grey until one is typed, grey past 500, sent with the finish', async () => {
    const sent: UpdateWorkItemRequest[] = [];
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF)],
      over: {
        updateWorkItem: (_workspace, _itemId, request) => {
          sent.push(request);
          if (request.override === undefined)
            return Promise.reject(blockedRefusal([blocker], 1, true));
          return Promise.resolve({
            ...recordOf(item(6, { title: 'Raf montajı', statusId: DONE, state: 'done' })),
            previousUpdatedBy: null,
          });
        },
      },
    });
    await finishRaf(world);
    const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
    expect(line.textContent).toContain('Finish it first, or remove the link.');
    await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
    const dialog = await world.view.findByRole('dialog', { name: /anyway\?$/ });
    expect(dialog.textContent).toContain('Still open');
    expect(dialog.textContent).toContain('IZM-4 Tadilat firması seçimi');
    const finish = within(dialog).getByRole('button', { name: 'Finish anyway' });
    expect((finish as HTMLButtonElement).disabled).toBe(true);
    const reason = within(dialog).getByRole('textbox', { name: /Why it can finish now/ });
    // At 500 it can be sent; over it the counter turns red and the primary is grey. The limit is reached by a paste, one event,
    // and crossed by a key: 501 typed keys cost 501 renders of the dialog (#1851).
    await person().click(reason);
    await person().paste('x'.repeat(500));
    expect((finish as HTMLButtonElement).disabled).toBe(false);
    await person().keyboard('x');
    expect((finish as HTMLButtonElement).disabled).toBe(true);
    expect(dialog.textContent).toContain('501/500');
    await person().clear(reason);
    await person().type(reason, '  Tedarikçi sözlü onay verdi.  ');
    expect((finish as HTMLButtonElement).disabled).toBe(false);
    await person().click(finish);
    await waitFor(() => {
      expect(sent.at(-1)).toMatchObject({
        status: DONE,
        override: { reason: 'Tedarikçi sözlü onay verdi.' },
      });
    });
    await leave(world);
  });

  test('when the dialog closes the keyboard is on the row, whose line, and the button that opened it, are gone', async () => {
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF)],
      over: {
        updateWorkItem: (_workspace, _itemId, request) =>
          request.override === undefined
            ? Promise.reject(blockedRefusal([blocker], 1, true))
            : Promise.resolve({
                ...recordOf(item(6, { title: 'Raf montajı', statusId: DONE, state: 'done' })),
                previousUpdatedBy: null,
              }),
      },
    });
    await finishRaf(world);
    const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
    await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
    const dialog = await world.view.findByRole('dialog', { name: /anyway\?$/ });
    await person().type(
      within(dialog).getByRole('textbox', { name: /Why it can finish now/ }),
      'Tedarikçi sözlü onay verdi.',
    );
    await person().click(within(dialog).getByRole('button', { name: 'Finish anyway' }));
    await waitFor(
      () => {
        expect(world.view.queryByRole('dialog', { name: /anyway\?$/ }) === null).toBe(true);
      },
      { timeout: 4000 },
    );
    await settle();
    expectFocusOn(rowOf(world, 'Raf montajı'));
    await leave(world);
  });

  test('a reason that was sent is not there for the next finish of the item (#2483)', async () => {
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF)],
      over: {
        updateWorkItem: (_workspace, _itemId, request) =>
          request.override === undefined
            ? Promise.reject(blockedRefusal([blocker], 1, true))
            : // Taken, and opened again by somebody at once: it can be finished anew.
              Promise.resolve({
                ...recordOf(item(6, { title: 'Raf montajı' })),
                previousUpdatedBy: null,
              }),
      },
    });
    const ask = async (): Promise<HTMLElement> => {
      await finishRaf(world);
      const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
      await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
      return await world.view.findByRole('dialog', { name: /anyway\?$/ });
    };
    const reasonIn = (dialog: HTMLElement): HTMLTextAreaElement =>
      within(dialog).getByRole<HTMLTextAreaElement>('textbox', { name: /Why it can finish now/ });
    const first = await ask();
    fireEvent.change(reasonIn(first), { target: { value: 'Sözlü onay var' } });
    await person().click(within(first).getByRole('button', { name: 'Finish anyway' }));
    await waitFor(
      () => {
        expect(first.isConnected).toBe(false);
      },
      { timeout: 4000 },
    );
    await settle();
    expect(reasonIn(await ask()).value).toBe('');
    await leave(world);
  });

  test('names three blockers and counts the rest, and a finish the server then refuses to this person says who may, keeping the reason', async () => {
    const more = [4, 7, 8, 9].map((n) => ({ ...blocker, id: id(n), key: `IZM-${String(n)}` }));
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF)],
      over: {
        updateWorkItem: (_workspace, _itemId, request) =>
          request.override === undefined
            ? Promise.reject(blockedRefusal(more, 4, true))
            : Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
      },
    });
    await finishRaf(world);
    const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
    await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
    const dialog = await world.view.findByRole('dialog', { name: /anyway\?$/ });
    expect(within(dialog).getAllByText(/^IZM-\d+ Tadilat firması seçimi$/)).toHaveLength(3);
    expect(within(dialog).getByText('and 1 more')).toBeDefined();
    const reason = within(dialog).getByRole<HTMLTextAreaElement>('textbox', {
      name: /Why it can finish now/,
    });
    await person().type(reason, 'Tedarikçi sözlü onay verdi.');
    await person().click(within(dialog).getByRole('button', { name: 'Finish anyway' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('You can’t finish it anyway any more');
    expect(reason.value).toBe('Tedarikçi sözlü onay verdi.');
    await settle();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: /Finish anyway|try again/i,
      }).disabled,
    ).toBe(true);
    await leave(world);
  });
});
