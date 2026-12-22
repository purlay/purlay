/**
 * The switch for single keys at the top of the shortcut list (D-453): first to take the focus, named and described, and with
 * single keys off the list names only what still works — a row left with no key says it is off.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { ShortcutsDialog } from './shortcuts-dialog';
import { singleKeysKey } from './single-keys';
import { SingleKeysProvider } from './single-keys-context';

installDom();

const open = async (
  storage = memoryStorage(),
  locale: 'en' | 'tr' = 'en',
  mac = true,
): ReturnType<typeof renderApp> =>
  await renderApp(
    <SingleKeysProvider userId="user-1">
      <ShortcutsDialog open mac={mac} modules={['chat']} onOpenChange={() => undefined} />
    </SingleKeysProvider>,
    { locale, storage },
  );

/** The keys a row of the list shows, by its words. */
const rowOf = (view: Awaited<ReturnType<typeof open>>, label: string): HTMLElement => {
  const words = view
    .getAllByText(label)
    .find((element) => element.hasAttribute('data-shortcut-label'));
  const row = words?.closest('li');
  if (!(row instanceof HTMLElement)) throw new Error(`no row ${label}`);
  return row;
};

describe('the switch in the shortcut list', () => {
  test('is the first thing focused, checked by default, and says what it turns off', async () => {
    const view = await open();
    const box = view.getByRole('checkbox', { name: 'Single-key shortcuts' });
    expectFocusOn(box);
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(box.getAttribute('aria-describedby')).not.toBeNull();
    expect(
      document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toContain('turned off, they do nothing. Shortcuts with ⌘,');
    await expectNoAxeViolations(view.getByRole('dialog'));
  });

  test('off a Mac, the words name Ctrl, as the caps beside them do', async () => {
    const view = await open(memoryStorage(), 'tr', false);
    expect(view.getByRole('dialog').textContent).toContain('Ctrl ile basılanlar');
    expect(view.getByRole('dialog').textContent).not.toContain('⌘');
  });

  test('off: a row of single keys says it is off, a chord keeps its keys, and the choice is kept', async () => {
    const storage = memoryStorage();
    const view = await open(storage);
    expect(rowOf(view, 'Reply to the focused message').querySelector('kbd')?.textContent).toBe('R');
    act(() => {
      fireEvent.click(view.getByRole('checkbox', { name: 'Single-key shortcuts' }));
    });
    const reply = rowOf(view, 'Reply to the focused message');
    expect(reply.querySelector('kbd')).toBeNull();
    expect(reply.textContent).toContain('No key: single-key shortcuts are off');
    expect(
      rowOf(view, 'Resolve or reopen the focused thread').querySelectorAll('kbd').length,
    ).toBeGreaterThan(0);
    expect(rowOf(view, 'Move between messages').textContent).not.toContain('Off');
    expect(storage.getItem(singleKeysKey('user-1'))).toBe('off');
    await expectNoAxeViolations(view.getByRole('dialog'));
  });

  test('kept off, the list opens with it off; on again, the keys come back', async () => {
    const storage = memoryStorage();
    storage.setItem(singleKeysKey('user-1'), 'off');
    const view = await open(storage, 'tr');
    const box = view.getByRole('checkbox', { name: 'Tek tuşlu kısayollar' });
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(rowOf(view, 'Kendi mesajınızı düzenle').textContent).toContain('Kapalı');
    act(() => {
      fireEvent.click(box);
    });
    expect(rowOf(view, 'Kendi mesajınızı düzenle').querySelector('kbd')?.textContent).toBe('E');
  });

  test('kept off, a chat message’s F (Fikre dönüştür, D-460) says it is off; on, its key is F', async () => {
    const storage = memoryStorage();
    storage.setItem(singleKeysKey('user-1'), 'off');
    const view = await renderApp(
      <SingleKeysProvider userId="user-1">
        <ShortcutsDialog open mac modules={['chat', 'projects']} onOpenChange={() => undefined} />
      </SingleKeysProvider>,
      { locale: 'tr', storage },
    );
    const row = (): HTMLElement => rowOf(view, 'Mesajı fikre dönüştür');
    expect(row().querySelector('kbd')).toBeNull();
    expect(row().textContent).toContain('Kapalı');
    expect(row().textContent).toContain('Bir mesajın açık Daha fazla menüsünde');
    act(() => {
      fireEvent.click(view.getByRole('checkbox', { name: 'Tek tuşlu kısayollar' }));
    });
    expect(row().querySelector('kbd')?.textContent).toBe('F');
  });
});
