/**
 * The field dialog on its own (D-457, F4): what it says of a name or an option it cannot keep, a number's currency and decimals,
 * and an option's tone, order and removal, each sent to the save as the draft it ends with.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, render, within } from '@testing-library/react';
import type { ProjectField } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { personLeft } from '../../../lib/page-person';
import { person } from '../../../testing/user';
import { TooltipProvider } from '../../../ui/tooltip';
import FieldDialog, { type FieldDialogTarget } from './field-dialog';
import type { FieldDraft } from './field-rules';

installDom();
// What a test typed and left waits for the page's life: the next one starts with nobody's.
afterEach(personLeft);

const optionId = (n: number): string =>
  `0197a2c0-0000-7000-8000-0000000003${String(n).padStart(2, '0')}`;
const STAGE: ProjectField = {
  id: '0197a2c0-0000-7000-8000-000000000201',
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: optionId(1), name: 'Teklif', tone: 'blue' },
    { id: optionId(2), name: 'Sözleşme', tone: 'green' },
    { id: optionId(3), name: 'Teslim', tone: 'amber' },
  ],
};
/** NFKC spells U+FDFA out as eighteen characters: forty of them fold longer than the tables keep. */
const UNFIT = '\uFDFA'.repeat(40);

interface Mounted {
  readonly dialog: HTMLElement;
  /** Every draft the dialog asked to save, in order. */
  readonly saved: FieldDraft[];
}

const mount = async (
  target: FieldDialogTarget,
  usage: Readonly<Record<string, number>> = {},
): Promise<Mounted> => {
  const saved: FieldDraft[] = [];
  const view = render(
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <TooltipProvider>
        <FieldDialog
          target={target}
          keptFor={{ userId: 'ayse', projectId: 'p1' }}
          fields={[]}
          usage={usage}
          onSave={({ draft }) => {
            saved.push(draft);
            return Promise.resolve(null);
          }}
          onClose={() => undefined}
          returnFocus={() => undefined}
        />
      </TooltipProvider>
    </I18nProvider>,
  );
  const title = target.mode === 'edit' ? 'Edit field' : 'New field';
  return { dialog: await view.findByRole('dialog', { name: title }), saved };
};

const optionNames = (dialog: HTMLElement): string[] =>
  within(dialog)
    .getAllByRole('textbox', { name: /^Option \d+ of \d+$/ })
    .map((box) => (box as HTMLInputElement).value);

const press = async (dialog: HTMLElement, name: string | RegExp): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
};

describe('what the dialog says it cannot keep', () => {
  test('a name too long once normalised is said as it is typed, and the save goes nowhere', async () => {
    const { dialog, saved } = await mount({ mode: 'create', kind: 'text' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: UNFIT } });
    expect(
      within(dialog).getByText('This name is too long once its characters are normalised'),
    ).toBeDefined();
    await press(dialog, 'Add field');
    expect(saved).toEqual([]);
  });

  test('an option emptied is said once a save is tried, and one too long as it is typed', async () => {
    const { dialog, saved } = await mount({ mode: 'edit', field: STAGE });
    fireEvent.change(within(dialog).getByDisplayValue('Teklif'), { target: { value: '' } });
    expect(within(dialog).queryByText('Name the option, or remove it with ✕')).toBeNull();
    fireEvent.change(within(dialog).getByDisplayValue('Sözleşme'), { target: { value: UNFIT } });
    expect(
      within(dialog).getByText('This name is too long once its characters are normalised'),
    ).toBeDefined();
    await press(dialog, 'Save');
    expect(within(dialog).getByText('Name the option, or remove it with ✕')).toBeDefined();
    expect(saved).toEqual([]);
  });

  test('a person field says it does not change who the item is assigned to', async () => {
    const { dialog } = await mount({ mode: 'create', kind: 'person' });
    expect(within(dialog).getByText(/does not change who an item is assigned to/)).toBeDefined();
  });
});

describe('a name sent with the Enter key', () => {
  test('saves as the button does', async () => {
    const { dialog, saved } = await mount({ mode: 'create', kind: 'text' });
    const box = within(dialog).getByLabelText('Name');
    fireEvent.change(box, { target: { value: 'Not' } });
    const form = box.closest('form');
    if (form === null) throw new Error('the name is not in a form');
    fireEvent.submit(form);
    await within(document.body).findByRole('dialog', { name: 'New field' });
    expect(saved.map((draft) => draft.name)).toEqual(['Not']);
  });
});

describe('a number’s look', () => {
  test('a currency is chosen from the short list or found by its code, and kept while another style is looked at', async () => {
    const { dialog, saved } = await mount({ mode: 'create', kind: 'number' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Bütçe' } });

    await press(dialog, /^TRY/);
    await person().click(await within(document.body).findByRole('menuitemradio', { name: /^EUR/ }));
    expect(within(dialog).getByRole('button', { name: /^EUR/ })).toBeDefined();

    await press(dialog, /^EUR/);
    await person().click(
      await within(document.body).findByRole('menuitemradio', { name: 'Other…' }),
    );
    const search = await within(dialog).findByRole('searchbox', { name: 'Search by code or name' });
    expect(document.activeElement === search).toBe(true);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(within(dialog).getByText('No currency matches')).toBeDefined();
    fireEvent.change(search, { target: { value: 'JPY' } });
    await press(dialog, /^JPY/);
    expect(within(dialog).queryByRole('searchbox')).toBeNull();

    await press(dialog, 'Percent');
    await press(dialog, 'Currency');
    await press(dialog, '2');
    await press(dialog, 'Add field');
    expect(saved.map((draft) => draft.kind === 'number' && draft.number)).toEqual([
      { style: 'currency', currency: 'JPY', decimals: 2 },
    ]);
  });
});

describe('a choice’s options', () => {
  test('a tone is chosen from the eight', async () => {
    const { dialog, saved } = await mount({ mode: 'edit', field: STAGE });
    await press(dialog, 'Colour of “Teklif”: Blue');
    await person().click(await within(document.body).findByRole('menuitemradio', { name: 'Red' }));
    await press(dialog, 'Save');
    expect(saved[0]?.options[0]?.tone).toBe('red');
  });

  test('an option is added empty, with the focus in it', async () => {
    const { dialog } = await mount({ mode: 'edit', field: STAGE });
    await press(dialog, 'Add option');
    expect(optionNames(dialog)).toEqual(['Teklif', 'Sözleşme', 'Teslim', '']);
    expect(
      document.activeElement === within(dialog).getByRole('textbox', { name: 'Option 4 of 4' }),
    ).toBe(true);
  });

  test('an option never named is said by its place when it is moved', async () => {
    const { dialog } = await mount({ mode: 'create', kind: 'select' });
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'Option 1 of 2' }), {
      key: 'ArrowDown',
      altKey: true,
    });
    expect(within(dialog).getByRole('status').textContent).toBe('Option 1 moved to position 2');
  });

  test('a used option asked about is kept when the person says so', async () => {
    const { dialog } = await mount({ mode: 'edit', field: STAGE }, { [optionId(2)]: 3 });
    await press(dialog, 'Remove “Sözleşme”');
    expect(within(dialog).getByText(/“Sözleşme” is chosen on 3 items/)).toBeDefined();
    await press(dialog, 'Keep it');
    expect(within(dialog).queryByText(/is chosen on/)).toBeNull();
    expect(optionNames(dialog)).toEqual(['Teklif', 'Sözleşme', 'Teslim']);
  });

  test('an option dragged by its grip onto another takes its place, with a line where it would go', async () => {
    const { dialog } = await mount({ mode: 'edit', field: STAGE });
    const rows = within(dialog).getAllByRole('listitem');
    const [first, , last] = rows;
    if (first === undefined || last === undefined) throw new Error('no option rows');
    const grip = first.querySelector('[draggable="true"]');
    if (grip === null) throw new Error('no grip');
    const dataTransfer = {
      effectAllowed: '',
      setData: (): undefined => undefined,
      setDragImage: (): undefined => undefined,
    };
    fireEvent.dragStart(grip, { dataTransfer });
    fireEvent.dragOver(last);
    expect(last.querySelector('.mark-forced')).not.toBeNull();
    fireEvent.drop(last);
    fireEvent.dragEnd(grip);
    expect(optionNames(dialog)).toEqual(['Sözleşme', 'Teslim', 'Teklif']);
    expect(dialog.querySelector('.mark-forced')).toBeNull();
  });
});
