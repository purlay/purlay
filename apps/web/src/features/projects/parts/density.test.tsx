/**
 * How tall the Projects tables' rows are: chosen by the density switch, kept on this device, the same for every table that
 * reads it, and still a choice for the page when the browser refuses to keep it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { TooltipProvider } from '../../../ui/tooltip';
import { DensitySwitch } from './density-switch';
import {
  LIST_DENSITY_CARRIED_KEY,
  listDensityFromDevice,
  setDensity,
  takeCarriedListDensity,
  useDensity,
} from './density';

installDom();

const KEY = 'purlay.projects.density';

afterEach(() => {
  setDensity('comfortable');
  localStorage.removeItem(KEY);
  localStorage.removeItem(LIST_DENSITY_CARRIED_KEY);
});

const Shown = ({ name }: { readonly name: string }): React.JSX.Element => (
  <p>{`${name}: ${useDensity()}`}</p>
);

describe('the rows’ density', () => {
  test('is comfortable until chosen; the switch makes it compact for every table, and keeps it on this device', async () => {
    const view = render(
      <>
        <Shown name="Overview" />
        <Shown name="List" />
      </>,
    );
    expect(view.getByText('Overview: comfortable')).toBeTruthy();
    const controls = render(
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: ['en'],
          load: () => Promise.resolve(en),
          target: { setAttribute: () => undefined },
        }}
      >
        <TooltipProvider>
          <DensitySwitch />
        </TooltipProvider>
      </I18nProvider>,
    );
    const pressed = await controls.findAllByRole('button');
    expect(pressed.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    const [, compact] = pressed;
    if (compact === undefined) throw new Error('no compact choice');
    fireEvent.click(compact);
    expect(view.getByText('Overview: compact')).toBeTruthy();
    expect(view.getByText('List: compact')).toBeTruthy();
    expect(localStorage.getItem(KEY)).toBe('compact');
    expect(
      controls.getAllByRole('button').map((button) => button.getAttribute('aria-pressed')),
    ).toEqual(['false', 'true']);
  });

  test('a choice the browser refuses to keep still holds for this page', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      const view = render(<Shown name="List" />);
      expect(view.getByText('List: comfortable')).toBeTruthy();
      act(() => {
        setDensity('compact');
      });
      expect(view.getByText('List: compact')).toBeTruthy();
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });

  test('drawn ahead of the browser (the prerendered shell), it is comfortable, as no device has chosen yet', () => {
    setDensity('compact');
    expect(renderToString(<Shown name="List" />)).toContain('List: comfortable');
  });
});

describe('the device’s density as the List’s one-time start (plan PR 5c)', () => {
  test('what the device chose for the List’s 48 becomes Spacious, a Compact stays, nothing stays nothing', () => {
    expect(listDensityFromDevice('comfortable')).toBe('spacious');
    expect(listDensityFromDevice('compact')).toBe('compact');
    expect(listDensityFromDevice(null)).toBeNull();
    expect(listDensityFromDevice('wide')).toBeNull();
  });

  test('is taken once: the second time, and a browser that keeps nothing, say nothing', () => {
    localStorage.removeItem(LIST_DENSITY_CARRIED_KEY);
    localStorage.setItem(KEY, 'comfortable');
    expect(takeCarriedListDensity()).toBe('spacious');
    expect(takeCarriedListDensity()).toBeNull();
    localStorage.removeItem(LIST_DENSITY_CARRIED_KEY);
    localStorage.removeItem(KEY);
    expect(takeCarriedListDensity()).toBeNull();
    expect(localStorage.getItem(LIST_DENSITY_CARRIED_KEY)).not.toBeNull();

    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      expect(takeCarriedListDensity()).toBeNull();
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});
