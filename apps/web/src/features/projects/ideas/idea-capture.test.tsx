/**
 * Writing an idea down in Fikirler (D-450 §3, D-451): C opens the dialog, a title is the one thing asked for, a bug adds its
 * severity, environment and steps, Enter saves and closes while ⌘↵ saves and stays for the next, a failed save keeps what was
 * written and sends it again under the same id, and a dialog closed unsaved brings its draft back, for that person's
 * workspace alone.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { CaptureIdeaRequest } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { onPhone, openIdeas, press } from '../testing/idea-screen-world';
import { anIdea } from '../testing/idea-world';
import { clearToasts, leave, must, settle } from '../testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
  // What was written and not saved waits for the page's life: the next test starts with nobody's.
  personLeft();
});

type View = Awaited<ReturnType<typeof openIdeas>>['view'];

const dialogOf = (view: View, name: string): HTMLElement => view.getByRole('dialog', { name });

const titleOf = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByLabelText<HTMLInputElement>('Title');

const write = (field: HTMLElement, value: string): void => {
  fireEvent.change(field, { target: { value } });
};

const enter = async (field: HTMLElement, modifier: { metaKey?: boolean } = {}): Promise<void> => {
  fireEvent.keyDown(field, { key: 'Enter', ...modifier });
  await settle();
};

const click = async (element: HTMLElement): Promise<void> => {
  fireEvent.click(element);
  await settle();
};

const toastText = (): string =>
  [...document.querySelectorAll('[aria-live="polite"] > div')]
    .map((toast) => toast.textContent)
    .join('|');

describe('writing an idea down', () => {
  test('C opens the dialog on the address, Enter in the title saves, closes it and says so with Open', async () => {
    const { view, sent } = await openIdeas([anIdea()]);
    await press('c');
    expect(view.world.history.stack.at(-1)).toContain('new=idea');
    const dialog = dialogOf(view, 'New idea');
    expectFocusOn(titleOf(dialog));
    write(titleOf(dialog), '  Karanlık tema  ');
    await enter(titleOf(dialog));
    expect(sent.captures).toHaveLength(1);
    expect(sent.captures[0]).toMatchObject({
      title: 'Karanlık tema',
      source: 'web',
      detail: { kind: 'idea' },
    });
    expect(view.queryByRole('dialog', { name: 'New idea' })).toBeNull();
    expect(view.world.history.stack.at(-1)).not.toContain('new=idea');
    expect(toastText()).toContain('F-901 added to Ideas');
    await click(view.getByRole('button', { name: 'Open' }));
    expect(view.world.history.stack.at(-1)).toContain(`idea=${must(sent.captures[0]).id}`);
    await leave({ view });
  });

  test('a title is the one thing asked for: none says so, keeps the focus there and sends nothing', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    expect(within(dialog).queryByText('Write a title')).toBeNull();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Write a title')).toBeTruthy();
    expect(titleOf(dialog).getAttribute('aria-describedby')).not.toBeNull();
    expectFocusOn(titleOf(dialog));
    expect(sent.captures).toEqual([]);
    await leave({ view });
  });

  test('a title past its limit is said as it is typed, and cannot be saved', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'a'.repeat(201));
    expect(within(dialog).getByText('At most 200 characters')).toBeTruthy();
    await enter(titleOf(dialog));
    expect(sent.captures).toEqual([]);
    await leave({ view });
  });

  test('a bug asks for its severity, environment and steps, and sends them as the server holds them', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    expect(within(dialog).queryByLabelText('Steps')).toBeNull();
    await click(
      within(within(dialog).getByRole('group', { name: 'Type' })).getByRole('button', {
        name: 'Bug',
      }),
    );
    const bug = dialogOf(view, 'New bug');
    write(titleOf(bug), 'Gönder düğmesi çalışmıyor');
    write(within(bug).getByLabelText('Note'), 'Hiçbir şey olmuyor');
    await click(
      within(within(bug).getByRole('group', { name: 'Severity' })).getByRole('button', {
        name: 'High',
      }),
    );
    write(within(bug).getByLabelText('Environment'), 'Firefox 140');
    write(within(bug).getByLabelText('Steps'), 'Mesaj yaz\n\n  Gönder’e bas  \n');
    await enter(titleOf(bug));
    expect(sent.captures).toEqual([
      {
        id: must(sent.captures[0]).id,
        title: 'Gönder düğmesi çalışmıyor',
        source: 'web',
        note: 'Hiçbir şey olmuyor',
        detail: {
          kind: 'bug',
          severity: 'high',
          environment: 'Firefox 140',
          steps: ['Mesaj yaz', 'Gönder’e bas'],
        },
      },
    ]);
    await leave({ view });
  });

  test('more steps than a bug holds, or a step too long, is said at once and stops the save at the steps', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    await click(
      within(within(dialog).getByRole('group', { name: 'Type' })).getByRole('button', {
        name: 'Bug',
      }),
    );
    const bug = dialogOf(view, 'New bug');
    write(titleOf(bug), 'Çok adımlı');
    const steps = within(bug).getByLabelText('Steps');
    expect(within(bug).getByText('One step a line')).toBeTruthy();
    write(steps, Array.from({ length: 21 }, (_, at) => `Adım ${String(at)}`).join('\n'));
    expect(within(bug).getByText('At most 20 steps')).toBeTruthy();
    await enter(titleOf(bug));
    expectFocusOn(steps);
    write(steps, 'x'.repeat(501));
    expect(within(bug).getByText('At most 500 characters a step')).toBeTruthy();
    expect(sent.captures).toEqual([]);
    await leave({ view });
  });

  test('⌘↵ saves and keeps the dialog for the next one: the same kind, every field empty, the focus in the title', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    await click(
      within(within(dialog).getByRole('group', { name: 'Type' })).getByRole('button', {
        name: 'Bug',
      }),
    );
    const bug = dialogOf(view, 'New bug');
    write(titleOf(bug), 'Birinci hata');
    write(within(bug).getByLabelText('Environment'), 'Safari');
    await enter(titleOf(bug), { metaKey: true });
    expect(sent.captures).toHaveLength(1);
    const next = dialogOf(view, 'New bug');
    expect(titleOf(next).value).toBe('');
    expect(within(next).getByLabelText<HTMLInputElement>('Environment').value).toBe('');
    expectFocusOn(titleOf(next));
    write(titleOf(next), 'İkinci hata');
    await enter(titleOf(next), { metaKey: true });
    expect(sent.captures).toHaveLength(2);
    expect(must(sent.captures[1]).id).not.toBe(must(sent.captures[0]).id);
    await leave({ view });
  });

  test('a save the server did not take keeps every word, says so, and sends the same id again', async () => {
    const asked: CaptureIdeaRequest[] = [];
    const { view } = await openIdeas(
      [anIdea()],
      {
        captureIdea: (_workspace, request) => {
          asked.push(request);
          return Promise.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
        },
      },
      '?new=idea',
    );
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Kaybolan yanıt');
    await enter(titleOf(dialog));
    expect(
      within(dialog).getByText('The idea was not saved; what you wrote is still here'),
    ).toBeTruthy();
    expect(titleOf(dialog).value).toBe('Kaybolan yanıt');
    await enter(titleOf(dialog));
    expect(asked).toHaveLength(2);
    expect(must(asked[1]).id).toBe(must(asked[0]).id);
    write(titleOf(dialog), 'Kaybolan yanıt, düzeltildi');
    expect(
      within(dialog).queryByText('The idea was not saved; what you wrote is still here'),
    ).toBeNull();
    await leave({ view });
  });

  test('a second press while it saves asks once, and the button says it is saving', async () => {
    const asked: CaptureIdeaRequest[] = [];
    const { view } = await openIdeas(
      [anIdea()],
      {
        captureIdea: (_workspace, request) => {
          asked.push(request);
          return new Promise(() => undefined);
        },
      },
      '?new=idea',
    );
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Bir kez');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    await click(save);
    await click(save);
    expect(asked).toHaveLength(1);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    expect(save.textContent).toContain('Saving');
    await leave({ view });
  });

  test('Escape closes it unsaved: the draft is kept and comes back saying so, Clear puts it away', async () => {
    const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Yarım kalan fikir');
    fireEvent.keyDown(titleOf(dialog), { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog', { name: 'New idea' })).toBeNull();
    expect(sent.captures).toEqual([]);
    await press('c');
    const again = dialogOf(view, 'New idea');
    expect(within(again).getByText('The draft you closed is back')).toBeTruthy();
    expect(titleOf(again).value).toBe('Yarım kalan fikir');
    await click(within(again).getByRole('button', { name: 'Clear' }));
    expect(titleOf(again).value).toBe('');
    expect(within(again).queryByText('The draft you closed is back')).toBeNull();
    expectFocusOn(titleOf(again));
    await click(within(again).getByRole('button', { name: 'Cancel' }));
    await press('c');
    expect(
      within(dialogOf(view, 'New idea')).queryByText('The draft you closed is back'),
    ).toBeNull();
    await leave({ view });
  });

  test('Cancel lets the draft go, one that came back too (#3059)', async () => {
    const { view } = await openIdeas([anIdea()], {}, '?new=idea');
    write(titleOf(dialogOf(view, 'New idea')), 'Yarım kalan fikir');
    fireEvent.keyDown(titleOf(dialogOf(view, 'New idea')), { key: 'Escape' });
    await settle();
    await press('c');
    const back = dialogOf(view, 'New idea');
    expect(titleOf(back).value).toBe('Yarım kalan fikir');
    write(titleOf(back), 'Yarım kalan fikir, uzadı');
    await click(within(back).getByRole('button', { name: 'Cancel' }));
    await press('c');
    const again = dialogOf(view, 'New idea');
    expect(titleOf(again).value).toBe('');
    expect(within(again).queryByText('The draft you closed is back')).toBeNull();
    await leave({ view });
  });

  test('taken away by another page, as Back does, it is kept as well (#2483)', async () => {
    const first = await openIdeas([anIdea()], {}, '?new=idea');
    write(titleOf(dialogOf(first.view, 'New idea')), 'Yarım kalan fikir');
    first.view.unmount();
    const { view } = await openIdeas([anIdea()], {}, '?new=idea');
    const again = dialogOf(view, 'New idea');
    expect(titleOf(again).value).toBe('Yarım kalan fikir');
    expect(within(again).getByText('The draft you closed is back')).toBeTruthy();
    await leave({ view });
  });

  test('closed with nothing written, nothing is kept; closed with the dialog opened by C, New idea takes the focus', async () => {
    const { view } = await openIdeas([anIdea()]);
    await press('c');
    await click(within(dialogOf(view, 'New idea')).getByRole('button', { name: 'Cancel' }));
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await press('c');
    expect(
      within(dialogOf(view, 'New idea')).queryByText('The draft you closed is back'),
    ).toBeNull();
    await leave({ view });
  });

  test('a draft that was saved is not kept: the next dialog starts empty', async () => {
    const { view } = await openIdeas([anIdea()], {}, '?new=idea');
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Kaydedilen');
    await enter(titleOf(dialog));
    await press('c');
    expect(
      within(dialogOf(view, 'New idea')).queryByText('The draft you closed is back'),
    ).toBeNull();
    await leave({ view });
  });

  test('Clear lets go why it was not saved too', async () => {
    const { view } = await openIdeas(
      [anIdea()],
      { captureIdea: () => Promise.reject(new ApiError(0, 'NETWORK', 'Lost.')) },
      '?new=idea',
    );
    write(titleOf(dialogOf(view, 'New idea')), 'Yarım kalan fikir');
    fireEvent.keyDown(titleOf(dialogOf(view, 'New idea')), { key: 'Escape' });
    await settle();
    await press('c');
    const again = dialogOf(view, 'New idea');
    await enter(titleOf(again));
    expect(within(again).getByRole('alert')).toBeTruthy();
    await click(within(again).getByRole('button', { name: 'Clear' }));
    expect(within(again).queryAllByRole('alert').length).toBe(0);
    await leave({ view });
  });

  test('what is written while it saves is the next idea’s, under an id of its own', async () => {
    const asked: CaptureIdeaRequest[] = [];
    let answer: () => void = () => undefined;
    const { view } = await openIdeas(
      [anIdea()],
      {
        captureIdea: (_workspace, request) => {
          asked.push(request);
          return new Promise((resolve) => {
            answer = (): void => {
              resolve(anIdea({ id: request.id, number: 900, title: request.title }));
            };
          });
        },
      },
      '?new=idea',
    );
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Birinci');
    await enter(titleOf(dialog), { metaKey: true });
    write(within(dialog).getByLabelText('Note'), 'İkincinin notu');
    answer();
    await settle();
    expect(titleOf(dialog).value).toBe('');
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>('Note').value).toBe('İkincinin notu');
    write(titleOf(dialog), 'İkinci');
    await enter(titleOf(dialog));
    expect(asked.map(({ title, note }) => [title, note])).toEqual([
      ['Birinci', undefined],
      ['İkinci', 'İkincinin notu'],
    ]);
    expect(must(asked[1]).id).not.toBe(must(asked[0]).id);
    await leave({ view });
  });

  test('closed while it saves and opened again, the new dialog stays open and holds nothing of what was saved', async () => {
    let answer: () => void = () => undefined;
    const { view } = await openIdeas(
      [anIdea()],
      {
        captureIdea: (_workspace, request) =>
          new Promise((resolve) => {
            answer = (): void => {
              resolve(anIdea({ id: request.id, number: 900, title: request.title }));
            };
          }),
      },
      '?new=idea',
    );
    const dialog = dialogOf(view, 'New idea');
    write(titleOf(dialog), 'Birinci');
    await enter(titleOf(dialog));
    fireEvent.keyDown(titleOf(dialog), { key: 'Escape' });
    await settle();
    await press('c');
    write(within(dialogOf(view, 'New idea')).getByLabelText('Note'), 'Sonradan');
    answer();
    await settle();
    const again = dialogOf(view, 'New idea');
    expect(titleOf(again).value).toBe('');
    expect(within(again).getByLabelText<HTMLTextAreaElement>('Note').value).toBe('Sonradan');
    await leave({ view });
  });

  test('on a phone it is the same dialog, and what it saves says it came from a phone', async () => {
    await onPhone(async () => {
      const { view, sent } = await openIdeas([anIdea()], {}, '?new=idea');
      const dialog = dialogOf(view, 'New idea');
      write(titleOf(dialog), 'Telefondan fikir');
      await enter(titleOf(dialog));
      expect(sent.captures[0]).toMatchObject({ title: 'Telefondan fikir', source: 'phone' });
      await leave({ view });
    });
  });
});
