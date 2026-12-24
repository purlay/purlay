/** Which focus a navigation takes for `<main>` and which it leaves: a new page's own field or heading (#697, #2367). */
import { installDom } from '../testing/dom';
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { expectFocusOn } from '../testing/focus';
import { fieldFocusFor, KEEPS_FOCUS, takeFocus } from './main';

installDom();

const page = (): { main: HTMLElement; field: HTMLElement; heading: HTMLElement } => {
  const view = render(
    <main tabIndex={-1}>
      <input aria-label="field" />
      <h2 tabIndex={-1} {...{ [KEEPS_FOCUS]: true }}>
        opened
      </h2>
    </main>,
  );
  return {
    main: view.getByRole('main'),
    field: view.getByRole('textbox'),
    heading: view.getByRole('heading'),
  };
};

describe('takeFocus', () => {
  test('takes a field’s focus where fields are not kept, and leaves it where they are', () => {
    const { main, field } = page();
    field.focus();
    takeFocus(main, true);
    expectFocusOn(field);
    takeFocus(main, false);
    expectFocusOn(main);
  });

  test('leaves a heading that says what was opened, in any window', () => {
    const { main, heading } = page();
    heading.focus();
    takeFocus(main, false);
    expectFocusOn(heading);
  });

  test('leaves the field of an address it was asked for, however often it is asked there, and no longer', () => {
    const { main, field } = page();
    fieldFocusFor.current = window.location.pathname;
    field.focus();
    takeFocus(main, false);
    takeFocus(main, false);
    expectFocusOn(field);

    fieldFocusFor.current = '/somewhere/else';
    takeFocus(main, false);
    expectFocusOn(main);
    expect(fieldFocusFor.current).toBeNull();
  });
});
