/**
 * An item's description, written formatted (D-384): read as it was written, bold and lists drawn; nothing changed until the
 * person writes; leaving it is one event for the text and its toolbar; a tool's press keeps the caret in the text.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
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

  test('a reference’s chip in the words is the item’s way in: pressing or focusing it never makes the editor (D-391)', async () => {
    const id = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          <DescriptionEditor
            heading={<h3>Description</h3>}
            source={{ text: `Önce [WEB-12](purlay:item/${id}) bitsin`, format: 'markdown' }}
            draft={null}
            maxLength={10_000}
            label="Description"
            placeholder="Add a description"
            invalid={false}
            describedBy={undefined}
            onChange={() => undefined}
            onLeave={() => undefined}
          />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
          referencedItems: () =>
            Promise.resolve([
              {
                id,
                key: 'WEB-12',
                title: 'Girişi düzelt',
                state: 'open',
                statusName: 'Sürüyor',
                statusTone: 'blue',
                statusGlyph: 'half',
                assigneeId: null,
                dueOn: null,
                projectId: null,
                projectName: null,
                archived: false,
              },
            ]),
        }),
      },
    );
    const chip = await view.findByRole('link', { name: 'WEB-12, Girişi düzelt, Sürüyor' });
    const standIn = view.getByRole('textbox', { name: 'Description' });
    fireEvent.pointerDown(chip);
    act(() => {
      chip.focus();
    });
    await new Promise((settle) => setTimeout(settle, 50));
    expect(standIn.isConnected).toBe(true);
    expect(view.container.querySelector('[contenteditable="true"]')).toBeNull();
  });

  test('reached by Tab and left by the next Tab before the editor is made there, the focus stays where the person took it', async () => {
    const view = await renderApp(
      <>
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
        />
        <button type="button">Next</button>
      </>,
    );
    // The editor's module is already fetched, as it is once the page has been idle.
    const standIn = await view.findByRole('textbox', { name: 'Description' });
    act(() => {
      standIn.focus();
    });
    await waitFor(() => {
      expect(view.container.querySelector('[contenteditable="true"]')).not.toBeNull();
    });
    view.unmount();
    const again = await renderApp(
      <>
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
        />
        <button type="button">Next</button>
      </>,
    );
    const field = await again.findByRole('textbox', { name: 'Description' });
    const next = again.getByRole('button', { name: 'Next' });
    // The focus lands, and the next Tab takes it on before the editor that focus asked for is drawn.
    field.focus();
    await Promise.resolve();
    await Promise.resolve();
    next.focus();
    await waitFor(() => {
      expect(again.container.querySelector('[contenteditable="true"]')).not.toBeNull();
    });
    await new Promise((settle) => setTimeout(settle, 20));
    expect(document.activeElement === next).toBe(true);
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
    // Pressed reads by its accent edge, not by a tint of 1.1:1 alone (audit 2 L6); an unpressed tool has none.
    expect(bold.className.split(' ')).toContain('border-accent');
    expect(
      within(toolbar).getByRole('button', { name: 'Italic' }).className.split(' '),
    ).not.toContain('border-accent');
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

  test('a link already there is changed in the dialog: its words are kept or changed, it is removed, and Cancel goes back to the text', async () => {
    const { view, box, changed } = await draw('[Şartname](<https://example.com/a>)');
    const link = box.querySelector('a');
    if (link === null) throw new Error('the link is not drawn');
    const selectLink = (): void => {
      act(() => {
        box.focus();
        const range = document.createRange();
        range.selectNodeContents(link);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
    };
    selectLink();
    fireEvent.keyDown(box, { key: 'U', code: 'KeyU', metaKey: true, shiftKey: true });
    let dialog = await view.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement === box).toBe(true);
    });
    selectLink();
    fireEvent.keyDown(box, { key: 'U', code: 'KeyU', metaKey: true, shiftKey: true });
    dialog = await view.findByRole('dialog');
    const words = within(dialog).getByRole('textbox', { name: 'Display text' });
    await person().clear(words);
    await person().type(words, 'Teknik şartname');
    expect((words as HTMLInputElement).value).toBe('Teknik şartname');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove link' }));
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(changed.at(-1)).not.toContain('](');
    });
  });

  test('its toolbar is walked by the arrows, Home and End; another key is the text’s', async () => {
    const { view, box } = await draw('Teklif');
    act(() => {
      box.focus();
    });
    const toolbar = view.getByRole('toolbar');
    const tools = within(toolbar).getAllByRole('button');
    const first = tools[0];
    const last = tools.at(-1);
    if (first === undefined || last === undefined) throw new Error('the toolbar has no tools');
    act(() => {
      first.focus();
    });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement === tools[1]).toBe(true);
    fireEvent.keyDown(document.activeElement ?? first, { key: 'ArrowLeft' });
    expect(document.activeElement === first).toBe(true);
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(document.activeElement === last).toBe(true);
    fireEvent.keyDown(last, { key: 'Home' });
    expect(document.activeElement === first).toBe(true);
    fireEvent.keyDown(first, { key: 'End' });
    expect(document.activeElement === last).toBe(true);
    fireEvent.keyDown(last, { key: 'a' });
    expect(document.activeElement === last).toBe(true);
  });

  test('the editor’s own keys that a description has no use for (preview, a table, a code block) do nothing', async () => {
    const { box, changed } = await draw('Teklif');
    act(() => {
      box.focus();
    });
    fireEvent.keyDown(box, { key: 'P', code: 'KeyP', metaKey: true, shiftKey: true });
    fireEvent.keyDown(box, { key: 'C', code: 'KeyC', metaKey: true, shiftKey: true, altKey: true });
    expect(changed).toEqual([]);
    expect(box.textContent).toBe('Teklif');
  });
});

/** The field as the panel or the dialog draws it, reached; gives back what it emitted and how often Escape was asked. */
const reach = async (
  source: DescriptionText,
  options: { framed?: boolean; invalid?: boolean } = {},
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  written: (DescriptionText | null)[];
  escaped: { count: number };
}> => {
  const written: (DescriptionText | null)[] = [];
  const escaped = { count: 0 };
  const view = await renderApp(
    <DescriptionEditor
      heading={<h3>Description</h3>}
      source={source}
      draft={null}
      maxLength={10_000}
      label="Description"
      placeholder="Add a description"
      invalid={options.invalid ?? false}
      describedBy={undefined}
      {...(options.framed === undefined ? {} : { framed: options.framed })}
      onChange={(next) => {
        written.push(next);
      }}
      onLeave={() => undefined}
      onEscape={() => {
        escaped.count += 1;
      }}
    />,
  );
  const standIn = await view.findByRole('textbox', { name: 'Description' });
  act(() => {
    standIn.focus();
  });
  await waitFor(() => {
    expect(standIn.isConnected).toBe(false);
  });
  return { view, written, escaped };
};

describe('a description the editor cannot hold as written', () => {
  test('plain words Markdown cannot say as typed are written in a plain field, stay plain, and Escape is the holder’s', async () => {
    const { view, written, escaped } = await reach({ text: ' girintili satır', format: 'plain' });
    const field = view.getByRole('textbox', { name: 'Description' });
    expect(field.tagName).toBe('TEXTAREA');
    await person().type(field, '!');
    expect(written.at(-1)).toEqual({ text: ' girintili satır!', format: 'plain' });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(escaped.count).toBe(1);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(escaped.count).toBe(1);
  });

  test('Markdown whose rewriting would change it past a fair diff is written as its Markdown, and stays Markdown', async () => {
    // Every bold written with underscores, which the editor writes with asterisks: too many changes to map the caret.
    const text = '__iş__ '.repeat(1_400).trimEnd();
    const { view, written } = await reach({ text, format: 'markdown' });
    const field = await waitFor(() => {
      const found = view.getByRole('textbox', { name: 'Description' });
      if (found.tagName !== 'TEXTAREA') throw new Error('not the field for its Markdown yet');
      return found;
    });
    expect((field as HTMLTextAreaElement).value).toBe(text);
    await person().type(field, '!');
    expect(written.at(-1)).toEqual({ text: `${text}!`, format: 'markdown' });
  });

  test('Markdown the editor would write otherwise opens as its Markdown, and one keystroke adds one character (audit 2 M1)', async () => {
    const text = '###### h6\n1) x\n~x~\nCall __init__ ok';
    const { view, written } = await reach({ text, format: 'markdown' });
    const field = await waitFor(() => {
      const found = view.getByRole('textbox', { name: 'Description' });
      if (found.tagName !== 'TEXTAREA') throw new Error('not the field for its Markdown');
      return found;
    });
    expect((field as HTMLTextAreaElement).value).toBe(text);
    await person().type(field, '!');
    expect(written.at(-1)).toEqual({ text: `${text}!`, format: 'markdown' });
  });

  test('framed and too long, its edge is said in red', async () => {
    const { view } = await reach(
      { text: 'Teklif', format: 'markdown' },
      { framed: true, invalid: true },
    );
    const field = view.getByRole('textbox', { name: 'Description' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.closest('.border-pill-red-dot')).not.toBeNull();
  });
});

describe('the editor fetched when the page is idle', () => {
  test('asks the browser for an idle moment, and calls it off when the field goes first', async () => {
    const asked: number[] = [];
    const cancelled: number[] = [];
    const idle = window as unknown as {
      requestIdleCallback?: (work: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    idle.requestIdleCallback = (): number => {
      asked.push(asked.length + 1);
      return asked.length;
    };
    idle.cancelIdleCallback = (handle: number): void => {
      cancelled.push(handle);
    };
    try {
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
      expect(asked.length).toBeGreaterThan(0);
      view.unmount();
      expect(cancelled).toEqual(asked);
    } finally {
      delete idle.requestIdleCallback;
      delete idle.cancelIdleCallback;
    }
  });
});

describe('the item picker in a description (D-393)', () => {
  const ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
  const item = {
    id: ID,
    key: 'WEB-12',
    title: 'Girişi düzelt',
    state: 'open',
    statusName: 'Sürüyor',
    statusTone: 'blue',
    statusGlyph: 'half',
    assigneeId: null,
    dueOn: null,
    projectId: null,
    projectName: null,
    archived: false,
  } as const;

  test('a # offers the items below the text; Enter writes the reference there, Esc closes it and not the panel', async () => {
    const changed: string[] = [];
    const escaped = { count: 0 };
    const asked: string[] = [];
    const Harness = (): React.JSX.Element => {
      const [draft, setDraft] = useState<DescriptionText | null>(null);
      return (
        <SessionGate>
          <WorkspaceScopeProvider slug="acme" notFound={null}>
            <DescriptionEditor
              heading={<h3>Description</h3>}
              source={{ text: '', format: 'markdown' }}
              draft={draft}
              maxLength={10_000}
              label="Description"
              placeholder="Add a description"
              invalid={false}
              describedBy={undefined}
              onChange={(next) => {
                changed.push(next?.text ?? '');
                setDraft(next);
              }}
              onLeave={() => undefined}
              onEscape={() => {
                escaped.count += 1;
              }}
            />
          </WorkspaceScopeProvider>
        </SessionGate>
      );
    };
    const view = await renderApp(<Harness />, {
      api: aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
        referenceCandidates: (_workspace, words) => {
          asked.push(words);
          return Promise.resolve([item]);
        },
        referencedItems: () => Promise.resolve([item]),
      }),
    });
    const standIn = await view.findByRole('textbox', { name: 'Description' });
    act(() => {
      standIn.focus();
    });
    const box = await waitFor(() => {
      const made = view.container.querySelector<HTMLElement>('[contenteditable="true"]');
      if (made === null) throw new Error('the editor has not been made');
      return made;
    });
    act(() => {
      box.focus();
    });
    // `/item` is chat's command: at the start of a description it is words, and nothing is asked.
    const command = new DataTransfer();
    command.setData('text/plain', '/item');
    fireEvent.paste(box, { clipboardData: command });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(view.queryByRole('listbox', { name: 'Items to refer to' })).toBeNull();
    expect(asked).toEqual([]);
    const words = new DataTransfer();
    words.setData('text/plain', ' Önce #gir');
    fireEvent.paste(box, { clipboardData: words });
    const list = await view.findByRole('listbox', { name: 'Items to refer to' });
    await view.findByRole('option', { name: /WEB-12/ });
    expect(asked).toEqual(['gir']);
    expect(box.getAttribute('aria-controls')).toBe(list.id);
    await expectNoAxeViolations(view.container);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(view.queryByRole('listbox', { name: 'Items to refer to' })).toBeNull();
    expect(escaped.count).toBe(0);
    fireEvent.paste(box, { clipboardData: words });
    await view.findByRole('option', { name: /WEB-12/ });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(changed.at(-1)).toContain(`[WEB-12](purlay:item/${ID})`);
    expect(changed.at(-1)).not.toContain('Girişi');
  });
  // Taken out while the focus is leaving, the live region makes Chrome drop a Tab already on its way to the next field.
  test('the live region stays in the page when the focus leaves the description', async () => {
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={null}>
          <DescriptionEditor
            heading={<h3>Description</h3>}
            source={{ text: '', format: 'markdown' }}
            draft={null}
            maxLength={10_000}
            label="Description"
            placeholder="Add a description"
            invalid={false}
            describedBy={undefined}
            onChange={() => undefined}
            onLeave={() => undefined}
            onEscape={() => undefined}
          />
          <button type="button">Next</button>
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
        }),
      },
    );
    const standIn = await view.findByRole('textbox', { name: 'Description' });
    act(() => {
      standIn.focus();
    });
    const box = await waitFor(() => {
      const made = view.container.querySelector<HTMLElement>('[contenteditable="true"]');
      if (made === null) throw new Error('the editor has not been made');
      return made;
    });
    act(() => {
      box.focus();
    });
    const region = view.container.querySelector('[role="status"]');
    expect(region).not.toBeNull();
    act(() => {
      view.getByRole('button', { name: 'Next' }).focus();
    });
    expect(view.container.querySelector('[role="status"]')).toBe(region);
  });
});
