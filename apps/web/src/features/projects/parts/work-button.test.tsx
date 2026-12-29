/**
 * The Projects buttons' tiers and heights (polish v5.2): a button is one height, never two height classes for the stylesheet's
 * order to settle (nothing merges classes here), a primary is a page head's 36 unless it sits in a toolbar, where it is the
 * toolbar's 32, and a disabled primary greys out like every other tier (owner, 2026-12-05, which reverses B7a), and a button that is merely busy or done does not.
 */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  InWorkDialog,
  WorkButton,
  WorkIconButton,
  workButtonClasses,
  type ButtonHeight,
  type Tier,
} from './work-button';
import { WorkMenu, WorkMenuItem } from './work-menu';
import { TooltipProvider } from '../../../ui/tooltip';

installDom();

const TIERS: readonly Tier[] = ['primary', 'secondary', 'ghost', 'danger', 'quiet'];
const HEIGHTS: readonly (ButtonHeight | undefined)[] = [undefined, 'small', 'control', 'primary'];

const named = (classes: string, pattern: RegExp): readonly string[] =>
  classes.split(' ').filter((name) => pattern.test(name));

describe('a Projects button', () => {
  test('is one height, one corner and one padding, whatever its tier and height', () => {
    for (const tier of TIERS) {
      for (const height of HEIGHTS) {
        const classes = workButtonClasses(tier, height);
        const say = `${tier} at ${height ?? 'its own height'}`;
        expect(named(classes, /^h-/), say).toHaveLength(1);
        expect(named(classes, /^rounded-/), say).toHaveLength(1);
        expect(named(classes, /^px-/), say).toHaveLength(1);
      }
    }
  });

  test('on a phone is a finger’s 40, or the touch 44 where it asks for it, one phone height either way', () => {
    for (const tier of TIERS) {
      expect(named(workButtonClasses(tier), /^max-phone:h-/), tier).toEqual(['max-phone:h-10']);
      expect(named(workButtonClasses(tier, 'small', undefined, 'touch'), /^max-phone:h-/)).toEqual([
        'max-phone:h-touch',
      ]);
    }
  });

  test('a small one is 28 with the scale’s 8 either side, the role table’s side for a 28px control (D-387, #1711)', () => {
    for (const tier of TIERS)
      expect(named(workButtonClasses(tier, 'small'), /^(h|px)-/), tier).toEqual([
        'h-small',
        'px-2',
      ]);
  });

  test('a primary is 36 in a page’s head and 32 in a toolbar, with a little more room either side than a secondary', () => {
    expect(named(workButtonClasses('primary'), /^h-/)).toEqual(['h-primary']);
    expect(named(workButtonClasses('primary', 'control'), /^(h|px)-/)).toEqual([
      'h-control',
      'px-3-5',
    ]);
    expect(named(workButtonClasses('secondary'), /^(h|px)-/)).toEqual(['h-control', 'px-3']);
    // A dialog's Cancel beside its primary: the primary's height, a control's corners.
    expect(named(workButtonClasses('secondary', 'primary'), /^(h|rounded)-/)).toEqual([
      'h-primary',
      'rounded-md',
    ]);
  });

  test('a primary is option A’s calm fill: the words at 500 like every tier, the corners a control’s at every height (buttons v1)', () => {
    for (const height of HEIGHTS) {
      const classes = workButtonClasses('primary', height);
      const say = `primary at ${height ?? 'its own height'}`;
      expect(classes, say).toContain('font-medium');
      expect(classes, say).not.toContain('font-semibold');
      expect(named(classes, /^rounded-/), say).toEqual(['rounded-md']);
    }
  });

  test('a filled button’s keyboard ring is the ink that shows on its fill, not the blue that vanished on it (buttons v1)', () => {
    expect(workButtonClasses('primary')).toContain('work-on-fill');
    expect(workButtonClasses('danger')).toContain('work-on-fill');
    expect(workButtonClasses('secondary')).not.toContain('work-on-fill');
  });

  test('a secondary hovers to its own lighter fill, a ghost to the ghost fill, and both press to the same one (D-400)', () => {
    const secondary = workButtonClasses('secondary').split(' ');
    const ghost = workButtonClasses('ghost').split(' ');
    expect(secondary).toContain('hover:bg-button-secondary-hover');
    expect(secondary).not.toContain('hover:bg-button-hover');
    expect(secondary).toContain('active:bg-button-press');
    expect(ghost).toContain('hover:bg-button-hover');
    expect(ghost).not.toContain('hover:bg-button-secondary-hover');
    expect(ghost).toContain('active:bg-button-press');
  });

  test('every tier lets the keyboard’s outline sit on it, a filled one too: no gap (owner, 2026-12-03)', () => {
    for (const tier of TIERS) {
      // No tier sets an offset of its own: each takes the screens' one rule, the outline on it (`index.css`).
      expect(workButtonClasses(tier).includes('outline-offset'), tier).toBe(false);
    }
  });

  test('a disabled primary is grey like every other tier, and its glyph takes the grey ink', () => {
    const { getByRole } = render(
      <WorkButton tier="primary" glyph="plus" disabled>
        New item
      </WorkButton>,
    );
    const button = getByRole('button', { name: 'New item' });
    expect(button.className).toContain('disabled:bg-disabled-bg');
    expect(button.className).toContain('disabled:text-disabled-ink');
    expect(button.className).not.toContain('primary-disabled');
    expect(button.querySelector('svg')?.getAttribute('class')).toContain(
      'group-disabled:text-disabled-ink',
    );
    for (const tier of TIERS) {
      expect(workButtonClasses(tier), tier).toContain('disabled:bg-disabled-bg');
    }
  });

  test('a button whose menu is open is drawn pressed, in the grey a step past the hover, its words in ink', async () => {
    const { getByRole } = render(
      <TooltipProvider>
        <WorkMenu trigger={<WorkButton glyph="filter">Filter</WorkButton>} label="Filter">
          <WorkMenuItem onSelect={() => undefined}>Overdue</WorkMenuItem>
        </WorkMenu>
        <WorkMenu trigger={<WorkIconButton glyph="more" label="More" />} label="More">
          <WorkMenuItem onSelect={() => undefined}>Copy link</WorkMenuItem>
        </WorkMenu>
      </TooltipProvider>,
    );
    for (const name of ['Filter', 'More']) {
      const trigger = getByRole('button', { name });
      await person().click(trigger);
      // The look is read from what the opener sets while open, never the tip's `data-state` on the same button.
      expect(trigger.getAttribute('aria-expanded'), name).toBe('true');
      expect(trigger.className, name).toContain('aria-expanded:bg-button-press');
      expect(trigger.className, name).toContain('aria-expanded:text-ink');
      await person().keyboard('{Escape}');
    }
    for (const tier of ['secondary', 'ghost'] as const) {
      expect(workButtonClasses(tier), tier).toContain('aria-expanded:bg-button-press');
    }
  });

  test('a disabled icon button is drawn in the disabled ink, with no hover or press fill, so it reads apart from an enabled one', () => {
    const { getByRole } = render(
      <TooltipProvider>
        <WorkIconButton glyph="chevron-up" label="Move up" disabled />
        <WorkIconButton glyph="chevron" label="Move down" />
      </TooltipProvider>,
    );
    const off = getByRole('button', { name: 'Move up' }).className.split(' ');
    expect(off).toContain('disabled:text-disabled-ink');
    expect(off).toContain('disabled:cursor-not-allowed');
    // Hover and press fills apply to an enabled button only: a disabled one must not light up under the pointer.
    for (const name of off.filter((each) => /(^|:)(hover|active):/.test(each))) {
      expect(name.startsWith('enabled:'), name).toBe(true);
    }
    expect(getByRole('button', { name: 'Move down' }).className).toContain(
      'enabled:hover:bg-button-hover',
    );
  });

  test('a menu opened inside a Projects dialog opens over the dialog’s scrim, not under it; on a page it stays a popover', async () => {
    const { getByRole, findByRole } = render(
      <TooltipProvider>
        <WorkMenu trigger={<WorkButton>On the page</WorkButton>} label="Page menu">
          <WorkMenuItem onSelect={() => undefined}>One</WorkMenuItem>
        </WorkMenu>
        <InWorkDialog.Provider value>
          <WorkMenu trigger={<WorkButton>In the dialog</WorkButton>} label="Dialog menu">
            <WorkMenuItem onSelect={() => undefined}>Two</WorkMenuItem>
          </WorkMenu>
        </InWorkDialog.Provider>
      </TooltipProvider>,
    );
    await person().click(getByRole('button', { name: 'In the dialog' }));
    const inDialog =
      (await findByRole('menuitem', { name: 'Two' }))
        .closest('[role=menu]')
        ?.className.split(' ') ?? [];
    // The dialog's scrim is `z-palette`: a menu under it is drawn but cannot be pressed.
    expect(inDialog).toContain('z-toast');
    expect(inDialog).not.toContain('covers-toasts');
    await person().keyboard('{Escape}');
    await person().click(getByRole('button', { name: 'On the page' }));
    const onPage =
      (await findByRole('menuitem', { name: 'One' }))
        .closest('[role=menu]')
        ?.className.split(' ') ?? [];
    expect(onPage).toContain('covers-toasts');
    expect(onPage).not.toContain('z-toast');
  });

  test('a busy or finished primary is not the grey one: only the disabled attribute greys it', () => {
    for (const outcome of ['done', 'failed'] as const) {
      const classes = workButtonClasses('primary', undefined, outcome);
      expect(classes, outcome).not.toContain('disabled:bg-disabled-bg');
      expect(classes, outcome).not.toContain('disabled:text-disabled-ink');
    }
  });
});

describe('a Projects button that waits on a request', () => {
  test('keeps the focus, refuses the press and sends no form, and looks as a disabled one does', async () => {
    let pressed = 0;
    let sent = 0;
    const { getByRole, rerender } = render(<WaitingForm waiting={false} />);
    function WaitingForm({ waiting }: { readonly waiting: boolean }): React.JSX.Element {
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            sent += 1;
          }}
        >
          <input aria-label="Name" />
          <WorkButton
            type="submit"
            waiting={waiting}
            onClick={() => {
              pressed += 1;
            }}
          >
            Send
          </WorkButton>
        </form>
      );
    }
    const button = getByRole('button', { name: 'Send' });
    button.focus();
    rerender(<WaitingForm waiting />);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await person().click(button);
    await person().keyboard('{Enter}');
    expect([pressed, sent]).toEqual([0, 0]);
    expectFocusOn(button);
    for (const tier of TIERS) {
      expect(workButtonClasses(tier), tier).toContain('data-waiting:bg-disabled-bg');
    }
    rerender(<WaitingForm waiting={false} />);
    await person().click(button);
    expect([pressed, sent]).toEqual([1, 1]);
  });

  test('it outranks `disabled`, which would drop the focus', () => {
    const { getByRole } = render(
      <WorkButton waiting disabled>
        Save
      </WorkButton>,
    );
    expect((getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
