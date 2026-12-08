/**
 * An item's description, written formatted (D-384): read as it was written, bold and lists drawn; nothing changed until the
 * person writes; leaving it is one event for the text and its toolbar; a tool's press keeps the caret in the text.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../testing/dom';
import { renderApp } from '../../testing/render';
import { DescriptionEditor, type DescriptionText } from './description-editor';

installDom();

const draw = async (
  first: string,
  outer: { submits: number; keys: string[] } = { submits: 0, keys: [] },
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  changed: string[];
  left: { count: number };
  escaped: { count: number };
  box: HTMLElement;
}> => {
  const changed: string[] = [];
  const left = { count: 0 };
  const escaped = { count: 0 };
  const Harness = (): React.JSX.Element => {
    const [draft, setDraft] = useState<DescriptionText | null>(null);
    return (
      // Held in a form, as the New item dialog holds it: the link dialog's keys and submit must not reach it.
      <form
        onSubmit={(event) => {
          event.preventDefault();
          outer.submits += 1;
        }}
        onKeyDown={(event) => {
          outer.keys.push(event.key);
        }}
      >
        <DescriptionEditor
          heading={<h3>Description</h3>}
          source={{ text: first, format: 'markdown' }}
          draft={draft}
          maxLength={10_000}
          label="Description"
          placeholder="Add a description"
          invalid={false}
          describedBy={undefined}
          onChange={(next) => {
            changed.push(next?.text ?? first);
            setDraft(next);
          }}
          onLeave={() => {
            left.count += 1;
          }}
          onEscape={() => {
            escaped.count += 1;
          }}
        />
        <button type="button">Elsewhere</button>
      </form>
    );
  };
  const view = await renderApp(<Harness />);
  // Reached, the field makes its editor there; until then the description is drawn as it reads.
  const standIn = await view.findByRole('textbox', { name: 'Description' });
  act(() => {
    standIn.focus();
  });
  const box = await waitFor(() => {
    const made = view.container.querySelector<HTMLElement>('[contenteditable="true"]');
    if (made === null) throw new Error('the editor has not been made');
    return made;
  });
  return { view, changed, left, escaped, box };
};

describe('the formatted description', () => {
  test('a press changes the field only on the focus it gives, so the editor made there takes the caret', async () => {
    const view = await renderApp(
      <DescriptionEditor
        heading={<h3>Description</h3>}
        source={{ text: 'Teklif', format: 'markdown' }}
        draft={null}
        maxLength={10_000}
        label="Description"
        placeholder="Add a description"
        invalid={false}
        describedBy={undefined}
        onChange={() => undefined}
        onLeave={() => undefined}
      />,
    );
    const standIn = await view.findByRole('textbox', { name: 'Description' });
    fireEvent.pointerDown(standIn);
    await new Promise((settle) => setTimeout(settle, 50));
    expect(standIn.isConnected).toBe(true);
    standIn.focus();
    const box = await waitFor(() => {
      const made = view.container.querySelector<HTMLElement>('[contenteditable="true"]');
      if (made === null) throw new Error('the editor has not been made');
      return made;
    });
    await waitFor(() => {
      expect(document.activeElement === box).toBe(true);
    });
  });

  test('Escape in the text is the holder’s (the panel closes), not the editor’s block selection', async () => {
    const { box, escaped } = await draw('Teklif');
    act(() => {
      box.focus();
    });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(escaped.count).toBe(1);
  });

  test('is read as it was written, bold and a list drawn, and changes nothing until written in', async () => {
    const { box, changed } = await draw('Üç **teklif** topla\n\n- Elektrik\n- Boya');
    expect(box.querySelector('strong')?.textContent).toBe('teklif');
    expect([...box.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      'Elektrik',
      'Boya',
    ]);
    expect(changed).toEqual([]);
  });

  test('plain words written before are held as they are: every character, its line breaks', async () => {
    const { box, changed } = await draw('Satır bir\nSatır iki');
    expect(box.textContent).toContain('Satır bir');
    expect(box.textContent).toContain('Satır iki');
    expect(changed).toEqual([]);
  });

  test('its toolbar shows while it is written; a tool keeps the caret in the text, and that is not leaving', async () => {
    const { view, box, left } = await draw('Teklif');
    // Reached to make it, the field handed its focus on to the editor; away from it, its toolbar is out of sight.
    expect(document.activeElement === box).toBe(true);
    act(() => {
      view.getByRole('button', { name: 'Elsewhere' }).focus();
    });
    left.count = 0;
    const toolbar = view.getByRole('toolbar', { hidden: true });
    expect(toolbar.getAttribute('aria-hidden')).toBe('true');
    act(() => {
      box.focus();
    });
    expect(toolbar.getAttribute('aria-hidden')).toBeNull();
    const bold = within(toolbar).getByRole('button', { name: 'Bold' });
    expect(bold.getAttribute('aria-pressed')).toBe('false');
    fireEvent.mouseDown(bold);
    fireEvent.click(bold);
    expect(document.activeElement === box).toBe(true);
    await waitFor(() => {
      expect(bold.getAttribute('aria-pressed')).toBe('true');
    });
    act(() => {
      within(toolbar).getByRole('button', { name: 'Italic' }).focus();
    });
    expect(left.count).toBe(0);
    act(() => {
      view.getByRole('button', { name: 'Elsewhere' }).focus();
    });
    expect(left.count).toBe(1);
    expect(toolbar.getAttribute('aria-hidden')).toBe('true');
  });

  test('a link is asked for in a dialog, and an address that is not http, https or mailto is refused', async () => {
    const outer = { submits: 0, keys: [] as string[] };
    const { view, box, changed } = await draw('Şartname', outer);
    act(() => {
      box.focus();
    });
    fireEvent.keyDown(box, { key: 'U', code: 'KeyU', metaKey: true, shiftKey: true });
    const dialog = await view.findByRole('dialog', { name: 'Add a link' });
    const address = within(dialog).getByRole('textbox', { name: 'Link address' });
    fireEvent.change(address, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Insert link' }));
    expect(within(dialog).getByRole('alert')).toBeDefined();
    expect(view.queryByRole('dialog')).not.toBeNull();
    fireEvent.change(address, { target: { value: 'https://example.com/şartname' } });
    fireEvent.keyDown(address, { key: 'Enter' });
    fireEvent.submit(address);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(changed.at(-1)).toContain('(<https://example.com/');
    // The form that holds the description neither submitted nor heard the dialog's keys.
    expect(outer.submits).toBe(0);
    expect(outer.keys).not.toContain('Enter');
  });
});
