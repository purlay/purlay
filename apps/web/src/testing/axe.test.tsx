/** The audit a component test holds itself to: what it asks beyond axe's own rules (`axe.ts`). */
import { render } from '@testing-library/react';
import { describe, expect, test } from 'bun:test';
import { Kbd } from '../ui/kbd';
import { expectNoAxeViolations } from './axe';
import { installDom } from './dom';

installDom();

describe('a key drawn in a control', () => {
  test('is refused where it would be read in the control’s name', async () => {
    const view = render(
      <button type="button">
        Search
        <Kbd>Mod+K</Kbd>
      </button>,
    );
    const refused = await expectNoAxeViolations(view.container).then(
      () => false,
      () => true,
    );
    expect(refused).toBe(true);
  });

  test('passes where it is left out of the name, and in words that are no control', async () => {
    const view = render(
      <>
        <button type="button" aria-keyshortcuts="Control+K">
          Search
          <Kbd inControl>Mod+K</Kbd>
        </button>
        <p>
          <Kbd>Esc</Kbd> closes
        </p>
      </>,
    );
    await expectNoAxeViolations(view.container);
  });
});
