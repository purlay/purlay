/**
 * The Projects dialog's Escape (dashboard v1.6 review, U2-M3): with an icon button's tip open, one Escape closes the dialog
 * (the tip, the newest layer, once took it), and the tip shows over the dialog; a menu the dialog opened still takes its own
 * Escape first, and the dialog stays.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { WorkIconButton } from './work-button';
import { WorkDialog } from './work-dialog';
import { WorkMenu, WorkMenuItem } from './work-menu';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const nothing = (): void => undefined;

/** A dialog holding an icon button with a tip and a menu, as the project dialogs do. */
const Opened = (): React.JSX.Element => {
  const [open, setOpen] = useState(true);
  return open ? (
    <WorkDialog
      onClose={() => {
        setOpen(false);
      }}
      title="Edit project"
      description="Its name and lead"
      closeLabel="Close"
      footer={null}
    >
      <WorkIconButton glyph="copy" label="Copy the key" />
      <WorkMenu label="Lead" trigger={<button type="button">Lead</button>}>
        <WorkMenuItem onSelect={nothing}>Ayşe</WorkMenuItem>
      </WorkMenu>
    </WorkDialog>
  ) : (
    <p>closed</p>
  );
};

describe('the Projects dialog', () => {
  test('a tip open over it: one Escape closes it', async () => {
    const view = await renderApp(<Opened />);
    await settle();
    const tipped = view.getByRole('button', { name: 'Copy the key' });
    act(() => {
      tipped.focus();
    });
    await settle();
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Copy the key');
    expect(
      document.querySelector('[role="tooltip"]')?.closest('[class*="z-toast"]'),
    ).not.toBeNull();
    fireEvent.keyDown(tipped, { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
  });

  test('a menu it opened takes its own Escape, even with a tip open: the dialog stays', async () => {
    const view = await renderApp(<Opened />);
    await settle();
    act(() => {
      view.getByRole('button', { name: 'Copy the key' }).focus();
    });
    await settle();
    await person().click(view.getByRole('button', { name: 'Lead' }));
    await settle();
    const item = view.getByRole('menuitem', { name: 'Ayşe' });
    // A tip shown for any reason while the menu is open must not turn the menu's Escape into the dialog's.
    expect(view.getByRole('menu')).toBeTruthy();
    // A tip open while the menu is (a keyboard's tip that lingers): the menu's Escape is still the menu's.
    act(() => {
      view.getByRole('button', { name: 'Copy the key', hidden: true }).focus();
      item.focus();
    });
    expect(document.querySelector('[role="tooltip"]'), 'a tip is showing').not.toBeNull();
    fireEvent.keyDown(item, { key: 'Escape' });
    await settle();
    // The Escape is the menu's layers' (Radix's), never the dialog's: it stays (aria-hidden while a menu is modal over it).
    expect(view.getByRole('dialog', { name: 'Edit project', hidden: true })).toBeTruthy();
  });
});
