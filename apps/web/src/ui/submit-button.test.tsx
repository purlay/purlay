/**
 * The submit button's three faces (`submit-button.tsx`): which one is read, that it keeps focus while it works, and that a
 * held one refuses a press without being `disabled`.
 */
import { installDom } from '../testing/dom';
import { describe, expect, mock, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { expectNoAxeViolations } from '../testing/axe';
import { expectFocusOn } from '../testing/focus';
import { renderApp } from '../testing/render';
import { SubmitButton, type SubmitPhase } from './submit-button';

installDom();

const inAForm = (phase: SubmitPhase, onSubmit: () => void, held = false): React.JSX.Element => (
  <form
    aria-label="Sign in"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <SubmitButton phase={phase} held={held} busyLabel="Signing in" doneLabel="Signed in">
      Sign in
    </SubmitButton>
  </form>
);

const shown = (button: HTMLElement): string[] =>
  [...button.querySelectorAll('[data-face][data-on]')].map((face) => face.textContent);

describe('SubmitButton', () => {
  test.each([
    ['idle', 'Sign in'],
    ['busy', 'Signing in'],
    ['done', 'Signed in'],
  ] as const)('%s shows one face, and is named by it', async (phase, words) => {
    const view = await renderApp(inAForm(phase, () => undefined));
    const button = view.getByRole('button', { name: words });
    expect(button.getAttribute('type')).toBe('submit');
    expect(shown(button)).toEqual([words]);
    // Every face is in the one cell, so the button is as wide as its widest and never changes size.
    expect(button.querySelectorAll('[data-face]')).toHaveLength(3);
    await expectNoAxeViolations(view.container);
  });

  test('at rest it submits its form', async () => {
    const onSubmit = mock(() => undefined);
    const view = await renderApp(inAForm('idle', onSubmit));
    fireEvent.click(view.getByRole('button'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(view.getByRole('button').hasAttribute('aria-disabled')).toBe(false);
  });

  test.each([
    ['busy', false],
    ['done', false],
    ['idle', true],
  ] as const)(
    '%s, held: %s — says it is unavailable, keeps focus, and submits nothing',
    async (phase, held) => {
      const onSubmit = mock(() => undefined);
      const view = await renderApp(inAForm(phase, onSubmit, held));
      const button = view.getByRole('button');
      button.focus();
      fireEvent.click(button);
      expect(onSubmit).not.toHaveBeenCalled();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      // Never `disabled`, which would drop the focus; never `aria-busy`, which says nothing on a button.
      expect(button.hasAttribute('disabled')).toBe(false);
      expect(button.hasAttribute('aria-busy')).toBe(false);
      expectFocusOn(button);
    },
  );

  test('the ring turns only while it works', async () => {
    const view = await renderApp(inAForm('idle', () => undefined));
    expect(view.container.querySelector('.action-spin')).toBeNull();
    view.rerender(inAForm('busy', () => undefined));
    expect(view.container.querySelector('.action-spin')).not.toBeNull();
  });
});
