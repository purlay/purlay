/**
 * An item's description, written formatted (D-382): read as it was written, bold and lists drawn; nothing changed until the
 * person writes; leaving it is one event for the text and its toolbar; a tool's press keeps the caret in the text.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../testing/dom';
import { renderApp } from '../../testing/render';
import { DescriptionEditor } from './description-editor';

installDom();

const draw = async (
  first: string,
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  changed: string[];
  left: { count: number };
  box: HTMLElement;
}> => {
  const changed: string[] = [];
  const left = { count: 0 };
  const Harness = (): React.JSX.Element => {
    const [text, setText] = useState(first);
    return (
      <>
        <DescriptionEditor
          heading={<h3>Description</h3>}
          value={text}
          label="Description"
          placeholder="Add a description"
          invalid={false}
          describedBy={undefined}
          onChange={(next) => {
            changed.push(next);
            setText(next);
          }}
          onLeave={() => {
            left.count += 1;
          }}
        />
        <button type="button">Elsewhere</button>
      </>
    );
  };
  const view = await renderApp(<Harness />);
  const box = await view.findByRole('textbox', { name: 'Description' });
  await waitFor(() => {
    expect(box.getAttribute('contenteditable')).toBe('true');
  });
  return { view, changed, left, box };
};

describe('the formatted description', () => {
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
    const { view, box } = await draw('Şartname');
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
  });
});
