/**
 * The button a menu opens from (#2747): a finger's or a pen's opens on the click, a mouse's at the press as Radix has it.
 */
import { installDom } from '../testing/dom';
import { describe, expect, test } from 'bun:test';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { act, createEvent, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { renderApp } from '../testing/render';
import { LONG_PRESS_MS } from './long-press';
import { MenuTrigger } from './menu-trigger';

installDom();

const Opens = ({ declines = false }: { readonly declines?: boolean }): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <RadixMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <MenuTrigger open={open} onOpenChange={setOpen}>
        <button
          type="button"
          onClick={(event) => {
            if (declines) event.preventDefault();
          }}
        >
          Status
        </button>
      </MenuTrigger>
      <RadixMenu.Content>
        <RadixMenu.Item>Done</RadixMenu.Item>
      </RadixMenu.Content>
    </RadixMenu.Root>
  );
};

interface Drawn {
  readonly button: HTMLElement;
  readonly isOpen: () => boolean;
  readonly press: (pointerType: string) => void;
}

const drawn = async (declines = false): Promise<Drawn> => {
  const view = await renderApp(<Opens declines={declines} />);
  const button = view.getByRole('button', { name: 'Status' });
  const isOpen = (): boolean => button.getAttribute('aria-expanded') === 'true';
  const press = (pointerType: string): void => {
    fireEvent.pointerDown(button, { pointerType, button: 0 });
  };
  return { button, isOpen, press };
};

describe('MenuTrigger', () => {
  for (const pointerType of ['touch', 'pen'])
    test(`opens on the click of a ${pointerType} tap, not at the press, and a second tap closes it`, async () => {
      const { button, isOpen, press } = await drawn();
      press(pointerType);
      expect(isOpen()).toBe(false);
      fireEvent.click(button);
      expect(isOpen()).toBe(true);
      press(pointerType);
      fireEvent.click(button);
      expect(isOpen()).toBe(false);
    });

  test('opens at a mouse’s press, and its click changes nothing', async () => {
    const { button, isOpen, press } = await drawn();
    press('mouse');
    expect(isOpen()).toBe(true);
    fireEvent.click(button);
    expect(isOpen()).toBe(true);
  });

  test('opens nothing where the browser took the press for a scroll', async () => {
    const { button, isOpen, press } = await drawn();
    press('touch');
    fireEvent.pointerCancel(button);
    fireEvent.click(button);
    expect(isOpen()).toBe(false);
  });

  test('opens nothing for a held finger', async () => {
    const { button, isOpen, press } = await drawn();
    press('touch');
    const late = createEvent.click(button);
    Object.defineProperty(late, 'timeStamp', { value: performance.now() + 2 * LONG_PRESS_MS });
    act(() => {
      fireEvent(button, late);
    });
    expect(isOpen()).toBe(false);
  });

  test('opens nothing for a tap its button declines', async () => {
    const { button, isOpen, press } = await drawn(true);
    press('touch');
    fireEvent.click(button);
    expect(isOpen()).toBe(false);
  });
});
