/**
 * The assignee picker (G0 M6): typed letters find a person as the comment's `@` does, Turkish i's alike; the person themself
 * first, then by name, the lead marked; a guest or a former member is never a choice, yet one holding the item is shown and
 * cleared by No one; the field keeps the focus and the arrows, Enter and Escape do the rest.
 */
import { describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { WorkspaceMember } from '@purlay/types';
import { setCollationLocale } from '../../../lib/collation';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { NO_PROFILE, WHEN, aUser } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { PersonPicker, assignableMembers } from './person-picker';

installDom();

const uid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const member = (name: string, displayName: string, n: number, guest = false): WorkspaceMember => ({
  user: { ...aUser(name, uid(n)), displayName },
  role: 'member',
  joinedAt: WHEN,
  profile: NO_PROFILE,
  ...(guest ? { accessKind: 'guest' as const } : {}),
});

const ME = member('dogancan', 'Doğancan', 1);
const ISIL = member('isil', 'Işıl Doğan', 2);
const ILKER = member('ilker', 'İlker Öztürk', 3);
const CAGLA = member('cagla', 'Çağla Şahin', 4);
const AYSE = member('ayse', 'Ayşe Yılmaz', 5);
const UMIT = member('umit', 'Ümit Çelik', 6, true);
const MEMBERS = [ILKER, UMIT, ISIL, ME, CAGLA, AYSE];
const FORMER = { ...aUser('burak', uid(9)), displayName: 'Burak Eski' };

const Harness = ({
  start = null,
  onChange,
}: {
  readonly start?: string | null;
  readonly onChange?: (id: string | null) => void;
}): React.JSX.Element => {
  const [value, setValue] = useState<string | null>(start);
  return (
    <>
      <PersonPicker
        label="Assignee"
        members={MEMBERS}
        meId={ME.user.id}
        leadId={AYSE.user.id}
        value={value}
        people={[...MEMBERS.map((each) => each.user), FORMER]}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        trigger={<button type="button">{`Assignee: ${value ?? 'none'}`}</button>}
      />
    </>
  );
};

const open = async (): Promise<void> => {
  const view = await renderApp(<Harness />);
  await person().click(await view.findByRole('button', { name: /^Assignee:/ }));
  await within(document.body).findByRole('listbox');
};

const names = (): string[] =>
  within(within(document.body).getByRole('listbox'))
    .getAllByRole('option')
    .map((option) => {
      // The face's initials are drawn, not read: the words are the rest.
      const words = option.cloneNode(true) as HTMLElement;
      for (const drawn of words.querySelectorAll('[aria-hidden="true"]')) drawn.remove();
      return words.textContent;
    });

describe('who can be chosen, and in what order', () => {
  test('the person first, then by name in Turkish order; a guest is not a choice; the lead is marked', () => {
    setCollationLocale('tr');
    expect(assignableMembers(MEMBERS, ME.user.id).map((each) => each.user.displayName)).toEqual([
      'Doğancan',
      'Ayşe Yılmaz',
      'Çağla Şahin',
      'Işıl Doğan',
      'İlker Öztürk',
    ]);
  });

  test('the list starts with No one, then the person, and marks the lead', async () => {
    setCollationLocale('en');
    await open();
    const shown = names();
    expect(shown[0]).toBe('Nobody');
    expect(shown[1]).toBe('Doğancan you');
    expect(shown.some((each) => each.startsWith('Ümit'))).toBe(false);
    expect(shown).toContain('Ayşe YılmazLead');
  });

  test('a former member holding it is shown and cleared by No one', async () => {
    const changed: (string | null)[] = [];
    const view = await renderApp(
      <Harness start={FORMER.id} onChange={(next) => changed.push(next)} />,
    );
    await person().click(await view.findByRole('button', { name: /^Assignee:/ }));
    const holder = await within(document.body).findByRole('option', { name: /Burak Eski/ });
    expect(holder.getAttribute('aria-selected')).toBe('true');
    expect(holder.textContent).toContain('Former member');
    await person().click(holder);
    expect(changed).toEqual([]);
    await person().click(view.getByRole('button', { name: /^Assignee:/ }));
    await person().click(await within(document.body).findByRole('option', { name: 'Nobody' }));
    expect(changed).toEqual([null]);
  });
});

describe('typing finds a person', () => {
  test.each([
    ['ış', 'Işıl Doğan'],
    ['IŞ', 'Işıl Doğan'],
    ['is', 'Işıl Doğan'],
    ['İl', 'İlker Öztürk'],
    ['il', 'İlker Öztürk'],
    ['ça', 'Çağla Şahin'],
    ['yil', 'Ayşe Yılmaz'],
  ])('%s finds %s first', async (typed, found) => {
    await open();
    await person().keyboard(typed);
    expect(names()[0]).toStartWith(found);
  });

  test('a name nobody has says so; a guest is never found', async () => {
    await open();
    await person().keyboard('ümit');
    expect(within(document.body).getByText('Nobody by that name')).toBeDefined();
  });
});

describe('the keys', () => {
  test('the field has the focus; the arrows move, Enter takes the one shown active', async () => {
    const changed: (string | null)[] = [];
    const view = await renderApp(<Harness onChange={(next) => changed.push(next)} />);
    await person().click(await view.findByRole('button', { name: /^Assignee:/ }));
    const field = await within(document.body).findByRole('combobox', { name: 'Assignee' });
    await waitFor(() => {
      expectFocusOn(field);
    });
    await person().keyboard('{ArrowDown}');
    const active = field.getAttribute('aria-activedescendant');
    expect(document.getElementById(active ?? '')?.textContent).toEndWith('Doğancan you');
    await person().keyboard('{Enter}');
    expect(changed).toEqual([ME.user.id]);
    expect(within(document.body).queryByRole('listbox')).toBeNull();
  });

  test('an Enter that ends a composition takes nobody, and the list stays open', async () => {
    const changed: (string | null)[] = [];
    const view = await renderApp(<Harness onChange={(next) => changed.push(next)} />);
    await person().click(await view.findByRole('button', { name: /^Assignee:/ }));
    const field = await within(document.body).findByRole('combobox', { name: 'Assignee' });
    // In Safari's order: the Enter comes after the composition says it ended.
    fireEvent.compositionStart(field);
    fireEvent.compositionEnd(field);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(changed).toEqual([]);
    expect(within(document.body).getByRole('listbox')).toBeDefined();
  });

  test('typed letters then Enter take the best match; Escape closes and gives nothing', async () => {
    const changed: (string | null)[] = [];
    const view = await renderApp(<Harness onChange={(next) => changed.push(next)} />);
    await person().click(await view.findByRole('button', { name: /^Assignee:/ }));
    await within(document.body).findByRole('combobox');
    await person().keyboard('çağ{Enter}');
    expect(changed).toEqual([CAGLA.user.id]);
    await person().click(view.getByRole('button', { name: /^Assignee:/ }));
    await within(document.body).findByRole('combobox');
    await person().keyboard('{Escape}');
    expect(within(document.body).queryByRole('listbox')).toBeNull();
    expect(changed).toEqual([CAGLA.user.id]);
  });
});
