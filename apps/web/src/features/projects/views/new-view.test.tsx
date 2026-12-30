/**
 * The New view form (views spec §4, §11) on its own: what a person chooses in it — a name, a type, who sees it, whether it starts
 * from what is on screen — is what is asked of `onCreate`; a name refused is said under it and the form stays open.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { ShippedViewKind } from './shipped-views';
import * as Popover from '@radix-ui/react-popover';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { personLeft } from '../../../lib/page-person';
import { SessionGate } from '../../session/session';
import { NewView, type NewViewAnswer, type NewViewAsk } from './new-view';
import { PROJECT_VIEWS } from './project-views';
import type { AddMode } from './view-bar';

installDom();
afterEach(personLeft);

interface Options {
  readonly mode?: AddMode;
  readonly kind?: ShippedViewKind;
  readonly modified?: boolean;
  readonly leads?: boolean;
  readonly problem?: (ask: Pick<NewViewAsk, 'name'>) => string | null;
  readonly create?: (ask: NewViewAsk) => Promise<NewViewAnswer>;
}

const madeAs = (ask: NewViewAsk): Promise<NewViewAnswer> =>
  Promise.resolve({ kind: 'made', name: ask.name });

const draw = async ({
  mode = 'add',
  kind = 'list',
  modified = false,
  leads = false,
  problem = (): string | null => null,
  create = madeAs,
}: Options = {}): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly asked: NewViewAsk[];
  readonly closed: { count: number };
}> => {
  const asked: NewViewAsk[] = [];
  const closed = { count: 0 };
  const view = await renderApp(
    <SessionGate>
      <Popover.Root open>
        <Popover.Anchor />
        <NewView
          projectId="p1"
          mode={mode}
          kinds={PROJECT_VIEWS}
          kind={kind}
          modified={modified}
          leads={leads}
          problem={problem}
          onCreate={(ask) => {
            asked.push(ask);
            return create(ask);
          }}
          onClose={() => {
            closed.count += 1;
          }}
        />
      </Popover.Root>
    </SessionGate>,
    { api: aSignedInApi() },
  );
  return { view, asked, closed };
};

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
};

describe('the New view form', () => {
  test('left by accident opens again with its name and type; who sees it is chosen again (#2483)', async () => {
    const first = await draw();
    const form = await first.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByLabelText(/^Name/), 'Yarım kalan');
    await person().click(within(form).getByRole('radio', { name: 'Board' }));
    await person().click(within(form).getByRole('radio', { name: /Everyone in this project/ }));
    first.view.unmount();

    const { view } = await draw();
    const again = await view.findByRole('dialog', { name: 'New view' });
    const name = within(again).getByLabelText<HTMLInputElement>(/^Name/);
    expect(name.value).toBe('Yarım kalan');
    expect([name.selectionStart, name.selectionEnd]).toEqual([11, 11]);
    expect(
      within(again).getByText('The draft you closed is back. Choose again: Who sees it'),
    ).toBeDefined();
    const checked = (radio: string | RegExp): string | null =>
      within(again).getByRole('radio', { name: radio }).getAttribute('aria-checked');
    expect([checked('Board'), checked(/Only me/)]).toEqual(['true', 'true']);
    await person().click(within(again).getByRole('button', { name: 'Cancel' }));
    view.unmount();
    const last = await draw();
    const empty = await last.view.findByRole('dialog', { name: 'New view' });
    expect(within(empty).getByLabelText<HTMLInputElement>(/^Name/).value).toBe('');
    last.view.unmount();
  });

  test('Clear empties the name that came back, keeps the type, and gives the name the focus (#2483)', async () => {
    const first = await draw();
    const form = await first.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByLabelText(/^Name/), 'Yarım kalan');
    await person().click(within(form).getByRole('radio', { name: 'Board' }));
    first.view.unmount();

    const { view } = await draw();
    const again = await view.findByRole('dialog', { name: 'New view' });
    await person().click(within(again).getByRole('button', { name: 'Clear' }));
    const name = within(again).getByLabelText<HTMLInputElement>(/^Name/);
    expect(name.value).toBe('');
    expect(document.activeElement === name).toBe(true);
    expect(within(again).getByRole('radio', { name: 'Board' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(within(again).queryByText('The draft you closed is back')).toBeNull();
    view.unmount();
  });

  test('Clear lets go what was said of the name too', async () => {
    const first = await draw();
    const form = await first.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByLabelText(/^Name/), 'Aylık');
    first.view.unmount();

    const { view } = await draw({ problem: () => 'A view with that name exists.' });
    const again = await view.findByRole('dialog', { name: 'New view' });
    await person().click(within(again).getByRole('button', { name: 'Create view' }));
    expect(within(again).getByText('A view with that name exists.')).toBeDefined();
    await person().click(within(again).getByRole('button', { name: 'Clear' }));
    expect(within(again).queryAllByText('A view with that name exists.').length).toBe(0);
    view.unmount();
  });

  /** The form with a name typed and Create view pressed, left by its closing. */
  const createAndLeave = async (options: Options, name: string): Promise<NewViewAsk[]> => {
    const { view, asked } = await draw(options);
    const form = await view.findByRole('dialog', { name: 'New view' });
    const field = within(form).getByLabelText<HTMLInputElement>(/^Name/);
    await person().clear(field);
    await person().type(field, name);
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    view.unmount();
    return asked;
  };
  const nameAgain = async (): Promise<string> => {
    const { view } = await draw();
    const form = await view.findByRole('dialog', { name: 'New view' });
    const { value } = within(form).getByLabelText<HTMLInputElement>(/^Name/);
    view.unmount();
    return value;
  };

  test('is asked for under one id until it is answered, from a form opened again too (#2483)', async () => {
    const down = { create: (): Promise<NewViewAnswer> => Promise.reject(new Error('down')) };
    const [first] = await createAndLeave(down, 'Geciken');
    const [second] = await createAndLeave({}, 'Geciken');
    expect(second?.id).toBe(first?.id ?? 'none');
    const [next] = await createAndLeave({}, 'Başka');
    expect(next?.id).not.toBe(first?.id);
  });

  test('once made it is no draft; a name refused keeps it (#2483)', async () => {
    await createAndLeave({}, 'Geciken');
    expect(await nameAgain()).toBe('');
    await createAndLeave(
      { create: () => Promise.resolve({ kind: 'refused', why: 'Taken' }) },
      'Alınmış',
    );
    expect(await nameAgain()).toBe('Alınmış');
  });

  test('made by an earlier press under another name, the name written since is kept (#2483)', async () => {
    await createAndLeave(
      { create: () => Promise.resolve({ kind: 'made', name: 'İlk ad' }) },
      'Yeni ad',
    );
    expect(await nameAgain()).toBe('Yeni ad');
  });

  test('what is chosen is what is asked: the name trimmed, the type, who sees it, and starting from what is on screen', async () => {
    const { view, asked } = await draw();
    const form = await view.findByRole('dialog', { name: 'New view' });
    const keys = person();
    await keys.type(within(form).getByLabelText(/^Name/), '  Kapalı işler ');
    expect(within(form).getByText('15/60', { exact: false })).toBeDefined();
    await keys.click(within(form).getByRole('radio', { name: 'Board' }));
    expect(within(form).getByRole('radio', { name: 'Board' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(within(form).getByRole('radio', { name: 'List' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    await keys.click(within(form).getByRole('radio', { name: /Everyone in this project/ }));
    expect(
      within(form)
        .getByRole('radio', { name: /Only me/ })
        .getAttribute('aria-checked'),
    ).toBe('false');
    const fromCurrent = within(form).getByRole('checkbox', { name: /Start from the current/ });
    expect((fromCurrent as HTMLInputElement).checked).toBe(false);
    await keys.click(fromCurrent);
    await keys.click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(asked).toMatchObject([
      { name: 'Kapalı işler', kind: 'board', visibility: 'shared', fromCurrent: true },
    ]);
    view.unmount();
  });

  test('Cancel closes the form and asks for nothing', async () => {
    const { view, asked, closed } = await draw();
    const form = await view.findByRole('dialog', { name: 'New view' });
    await person().click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(closed.count).toBe(1);
    expect(asked).toEqual([]);
    view.unmount();
  });

  test('a view saved from a changed one starts from it, under its own title, and a lead is told they alone change it', async () => {
    const { view } = await draw({ mode: 'save', kind: 'board', leads: true });
    const form = await view.findByRole('dialog', { name: 'Save as new view' });
    const fromCurrent = within(form).getByRole('checkbox', { name: /Start from the current/ });
    expect((fromCurrent as HTMLInputElement).checked).toBe(true);
    expect(within(form).getByRole('radio', { name: 'Board' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(
      within(form).getByText('Everyone in this project sees it; you can change it'),
    ).toBeDefined();
    view.unmount();
  });

  test('a name refused before asking is said under it, nothing is asked, and typing or choosing who sees it takes the words back', async () => {
    const { view, asked } = await draw({
      problem: ({ name }) => (name === 'Board' ? 'That name is a standard view’s.' : null),
    });
    const form = await view.findByRole('dialog', { name: 'New view' });
    const keys = person();
    const name = within(form).getByLabelText(/^Name/);
    await keys.type(name, 'Board');
    await keys.click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(within(form).getByText('That name is a standard view’s.')).toBeDefined();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(asked).toEqual([]);
    await keys.click(within(form).getByRole('radio', { name: /Everyone in this project/ }));
    expect(within(form).queryByText('That name is a standard view’s.')).toBeNull();
    view.unmount();
  });

  test('a name the server refuses is said under it, and the form stays open to put it right', async () => {
    const { view, asked, closed } = await draw({
      create: () => Promise.resolve({ kind: 'refused', why: 'A view with that name exists.' }),
    });
    const form = await view.findByRole('dialog', { name: 'New view' });
    const keys = person();
    await keys.type(within(form).getByLabelText(/^Name/), 'Aylık');
    await keys.click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(asked).toHaveLength(1);
    expect(within(form).getByText('A view with that name exists.')).toBeDefined();
    expect(closed.count).toBe(0);
    await keys.type(within(form).getByLabelText(/^Name/), 'x');
    expect(within(form).queryByText('A view with that name exists.')).toBeNull();
    view.unmount();
  });
});
