/** Which focus a navigation takes for `<main>` and which it leaves: a new page's own field or heading (#697, #2367). */
import { installDom } from '../testing/dom';
import { describe, test } from 'bun:test';
import { render } from '@testing-library/react';
import { expectFocusOn } from '../testing/focus';
import { KEEPS_FOCUS, takeFocus } from './main';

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
});
