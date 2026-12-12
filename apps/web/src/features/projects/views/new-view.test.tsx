/**
 * The New view form (views spec §4, §11) on its own: what a person chooses in it — a name, a type, who sees it, whether it starts
 * from what is on screen — is what is asked of `onCreate`; a name refused is said under it and the form stays open.
 */
import { describe, expect, test } from 'bun:test';
import type { ShippedViewKind } from './shipped-views';
import * as Popover from '@radix-ui/react-popover';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { NewView, type NewViewAsk } from './new-view';
import { PROJECT_VIEWS } from './project-views';
import type { AddMode } from './view-bar';

installDom();

interface Options {
  readonly mode?: AddMode;
  readonly kind?: ShippedViewKind;
  readonly modified?: boolean;
  readonly leads?: boolean;
  readonly problem?: (name: string) => string | null;
  readonly create?: (ask: NewViewAsk) => Promise<string | null>;
}

const draw = async ({
  mode = 'add',
  kind = 'list',
  modified = false,
  leads = false,
  problem = (): string | null => null,
  create = (): Promise<string | null> => Promise.resolve(null),
}: Options = {}): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly asked: NewViewAsk[];
  readonly closed: { count: number };
}> => {
  const asked: NewViewAsk[] = [];
  const closed = { count: 0 };
  const view = await renderApp(
    <Popover.Root open>
      <Popover.Anchor />
      <NewView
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
    </Popover.Root>,
    { api: aSignedInApi() },
  );
  return { view, asked, closed };
};

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
};

describe('the New view form', () => {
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
    expect(asked).toEqual([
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
      problem: (name) => (name === 'Board' ? 'That name is a standard view’s.' : null),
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
      create: () => Promise.resolve('A view with that name exists.'),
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
