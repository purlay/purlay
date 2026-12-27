/**
 * Which layer an Escape closes while another is still fading out (#2599). The test's DOM runs no animation: a style gives every
 * closing layer the fade's name, as the stylesheet does, so Radix keeps it drawn for as long as the test looks.
 */
import { installDom } from '../testing/dom';
import { beforeEach, describe, expect, onTestFinished, test } from 'bun:test';
import { act, type RenderResult } from '@testing-library/react';
import { useState } from 'react';
import { renderApp } from '../testing/render';
import { person } from '../testing/user';
import { DateField } from './date-field';
import { Dialog } from './dialog';
import { Menu, MenuItem } from './menu';
import { Tooltip } from './tooltip';

installDom();

beforeEach(() => {
  const fade = document.createElement('style');
  fade.textContent = '[data-state="closed"] { animation-name: pop-out }';
  document.head.append(fade);
  onTestFinished(() => {
    fade.remove();
  });
});

const nothing = (): void => undefined;

/** Each layer over the one dialog, and how often the dialog was asked to close. */
const Page = ({ onClose = nothing }: { readonly onClose?: () => void }): React.JSX.Element => {
  const [open, setOpen] = useState(true);
  const [second, setSecond] = useState(false);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
          setOpen(next);
        }}
        title="First"
        description="D"
        closeLabel="Close"
      >
        <input aria-label="Name" />
        <Menu trigger={<button type="button">Options</button>}>
          <MenuItem onSelect={nothing}>Plain</MenuItem>
        </Menu>
        <DateField label="Due" value="2026-12-28" onChange={nothing} />
        <button
          type="button"
          onClick={() => {
            setSecond(true);
          }}
        >
          More
        </button>
      </Dialog>
      <Dialog
        open={second}
        onOpenChange={setSecond}
        title="Second"
        description="D"
        closeLabel="Close the second"
      >
        <input aria-label="Topic" />
      </Dialog>
      {/* Closed, faded by the same style, and no layer. */}
      <button type="button" data-state="closed" data-testid="toggle" />
    </>
  );
};

/** A menu on the page itself: over a dialog no tip opens in one (`behindADialog`). */
const MenuWithATip = (): React.JSX.Element => (
  <Menu trigger={<button type="button">Options</button>}>
    <MenuItem onSelect={nothing}>Plain</MenuItem>
    <Tooltip content="What it does">
      <button type="button">Tipped</button>
    </Tooltip>
  </Menu>
);

const FIRST = '[aria-labelledby][role="dialog"]';

/** The states of what `selector` names, in the page's order; none is no longer drawn. */
const states = (selector: string): (string | undefined)[] =>
  [...document.querySelectorAll<HTMLElement>(selector)].map(({ dataset }) => dataset['state']);

const escape = (): Promise<void> => person().keyboard('{Escape}');

/** What opens over the dialog, and what of it is drawn. */
const LAYERS: readonly {
  readonly layer: string;
  readonly drawn: string;
  readonly open: (view: RenderResult) => Promise<unknown>;
}[] = [
  {
    layer: 'a tip',
    drawn: '[role="tooltip"]',
    open: async (view): Promise<void> => {
      act(() => {
        view.getByRole('button', { name: 'Close' }).focus();
      });
      await view.findByRole('tooltip');
    },
  },
  {
    layer: 'a menu',
    drawn: '[role="menu"]',
    open: async (view): Promise<void> => {
      await person().click(view.getByRole('button', { name: 'Options' }));
      await view.findByRole('menu');
    },
  },
  {
    layer: 'a popover',
    drawn: '[role="dialog"][aria-label="Due"]',
    open: async (view): Promise<void> => {
      await person().click(view.getByRole('button', { name: /Due/ }));
      await view.findByRole('dialog', { name: 'Due' });
    },
  },
  {
    layer: 'a second window',
    drawn: `${FIRST}:has([aria-label="Topic"])`,
    open: async (view): Promise<void> => {
      await person().click(view.getByRole('button', { name: 'More' }));
      await view.findByRole('dialog', { name: 'Second' });
    },
  },
];

const DIALOG = `${FIRST}:has([aria-label="Name"])`;

describe('an Escape', () => {
  for (const { layer, drawn, open } of LAYERS)
    test(`closes ${layer} over a dialog alone, and the next one, while it fades, the dialog, once`, async () => {
      let asked = 0;
      const view = await renderApp(
        <Page
          onClose={() => {
            asked++;
          }}
        />,
      );
      await open(view);
      expect(states(drawn)).not.toEqual(['closed']);

      await escape();
      expect(states(drawn)).toEqual(['closed']);
      expect(states(DIALOG)).toEqual(['open']);
      expect(asked).toBe(0);

      await escape();
      expect(states(drawn)).toEqual([]);
      expect(states(DIALOG)).toEqual(['closed']);
      expect(asked).toBe(1);
    });

  test('closes the dialog while the tip the focus has just left fades', async () => {
    const view = await renderApp(<Page />);
    act(() => {
      view.getByRole('button', { name: 'Close' }).focus();
    });
    await view.findByRole('tooltip');
    act(() => {
      view.getByLabelText('Name').focus();
    });
    expect(states('[role="tooltip"]')).toEqual(['closed']);
    await escape();
    expect(states(DIALOG)).toEqual(['closed']);
  });

  test('closes a menu while the tip of a control in it fades', async () => {
    const view = await renderApp(<MenuWithATip />);
    await person().click(view.getByRole('button', { name: 'Options' }));
    const tipped = await view.findByRole('button', { name: 'Tipped' });
    act(() => {
      tipped.focus();
    });
    await view.findByRole('tooltip');
    act(() => {
      view.getByRole('menuitem', { name: 'Plain' }).focus();
    });
    expect(states('[role="tooltip"]')).toEqual(['closed']);
    expect(states('[role="menu"]')).toEqual(['open']);
    await escape();
    expect(states('[role="menu"]')).toEqual(['closed']);
  });

  test('ends no fade but a layer’s, and another key none at all', async () => {
    const view = await renderApp(<Page />);
    act(() => {
      view.getByRole('button', { name: 'Close' }).focus();
    });
    await view.findByRole('tooltip');
    act(() => {
      view.getByLabelText('Name').focus();
    });
    let told = 0;
    view.getByTestId('toggle').addEventListener('animationend', () => {
      told++;
    });
    await person().keyboard('a');
    expect(states('[role="tooltip"]')).toEqual(['closed']);
    await escape();
    expect(states('[role="tooltip"]')).toEqual([]);
    expect(told).toBe(0);
  });
});
