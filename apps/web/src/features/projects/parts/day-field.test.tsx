/**
 * A form's day field (F9): a button drawn as a field that opens the product's day picker, by the keyboard alone; the day shown
 * with its year in the screen's language; Today the workspace's day, not the browser's, across a midnight between the two.
 */
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { MeResponse } from '@purlay/types';
import { typeDay } from '../../../testing/date';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { DayField } from './day-field';

installDom();

afterEach(() => {
  setSystemTime();
});

const Form = ({
  first,
  size,
}: {
  readonly first: string | null;
  readonly size: 'dialog' | 'small';
}): React.JSX.Element => {
  const [day, setDay] = useState(first);
  return (
    <>
      <label htmlFor="start">Start</label>
      <DayField id="start" label="Start" value={day} onChange={setDay} size={size} />
      <output>{day ?? 'none'}</output>
    </>
  );
};

const draw = async (
  first: string | null,
  options: {
    readonly zone?: string;
    readonly locale?: 'en' | 'tr';
    readonly size?: 'dialog' | 'small';
  } = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const session = aSession();
  const me: MeResponse = {
    ...session,
    memberships: session.memberships.map((membership) =>
      options.zone === undefined
        ? membership
        : { ...membership, timeZone: options.zone, effectiveTimeZone: options.zone },
    ),
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Form first={first} size={options.size ?? 'dialog'} />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({ me: () => Promise.resolve(me) }),
      ...(options.locale === undefined ? {} : { locale: options.locale }),
    },
  );
  await view.findByRole('button', { name: /^Start: / });
  return view;
};

describe('a form’s day field', () => {
  test('shows the day with its year; Enter opens the picker on it, Escape closes it with the focus back and nothing changed', async () => {
    const view = await draw('2027-04-20');
    const field = view.getByRole('button', { name: 'Start: Apr 20, 2027' });
    expect(field.textContent).toBe('Apr 20, 2027');
    field.focus();
    await person().keyboard('{Enter}');
    const picker = await view.findByRole('dialog', { name: 'Start' });
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('data-day')).toBe('2027-04-20');
    });
    await person().keyboard('{ArrowRight}{Escape}');
    expect(picker.isConnected).toBe(false);
    expectFocusOn(field);
    expect(view.getByRole('status', { hidden: true }).textContent).toBe('2027-04-20');
  });

  test('the small field (More filters’) is a finger’s height on a narrow window, as the panel’s other rows are', async () => {
    // happy-dom lays nothing out: the narrow window's touch height is read from the class that sets it (the e2e measures it).
    const view = await draw(null, { size: 'small' });
    const field = view.getByRole('button', { name: /^Start: / });
    expect(field.className.split(' ')).toContain('max-narrow:h-touch');
  });

  test('arrows and Enter in the month pick a day; No date empties the field, which says so', async () => {
    const view = await draw('2027-04-20');
    view.getByRole('button', { name: /^Start: / }).focus();
    await person().keyboard('{Enter}');
    await view.findByRole('dialog', { name: 'Start' });
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('data-day')).toBe('2027-04-20');
    });
    await person().keyboard('{ArrowDown}{Enter}');
    expect(view.getByRole('status', { hidden: true }).textContent).toBe('2027-04-27');
    const field = view.getByRole('button', { name: 'Start: Apr 27, 2027' });
    expectFocusOn(field);
    await person().keyboard('{Enter}');
    const picker = await view.findByRole('dialog', { name: 'Start' });
    within(picker).getByRole('button', { name: 'No date' }).focus();
    await person().keyboard('{Enter}');
    expect(view.getByRole('status', { hidden: true }).textContent).toBe('none');
    expect(view.getByRole('button', { name: 'Start: No date' }).textContent).toBe('No date');
  });

  test('in Turkish it shows the day as Turkish writes it and reads a month typed by its name', async () => {
    const view = await draw(null, { locale: 'tr' });
    expect(view.getByRole('button', { name: 'Start: Tarih yok' })).toBeDefined();
    await typeDay(view, 'Start', '24 aralık 2026');
    expect(view.getByRole('button', { name: /^Start: / }).textContent).toBe('24 Ara 2026');
  });

  test('Today is the workspace’s day: past its midnight in Istanbul it is the next day, while the browser’s is still the last', async () => {
    // 21:30 UTC on Dec 31 is 00:30 on Jan 1 in Istanbul; the test's own zone is UTC (`renderApp`).
    setSystemTime(new Date('2026-12-31T21:30:00.000Z'));
    const view = await draw(null, { zone: 'Europe/Istanbul' });
    view.getByRole('button', { name: /^Start: / }).focus();
    await person().keyboard('{Enter}');
    const picker = await view.findByRole('dialog', { name: 'Start' });
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('data-day')).toBe('2027-01-01');
    });
    expect(within(picker).getByText('January 2027')).toBeDefined();
    within(picker)
      .getByRole('button', { name: /^Today/ })
      .focus();
    await person().keyboard('{Enter}');
    expect(view.getByRole('status', { hidden: true }).textContent).toBe('2027-01-01');
    expect(view.getByRole('button', { name: /^Start: / }).textContent).toBe('Jan 1, 2027');
  });
});
