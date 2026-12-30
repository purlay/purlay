/**
 * A failed `expect` says which element it was given, at once. Bun prints a value it was handed to the end, and an element
 * holds the whole of happy-dom: 31 s for one failed `toBeNull()` on a project's List, and no element named in the end.
 */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from './dom';

installDom();

const saidBy = (failing: () => void): string => {
  try {
    failing();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('it did not fail');
};

const drawn = (): { readonly option: HTMLElement; readonly field: HTMLElement } => {
  const view = render(
    <div>
      <button type="button" role="option" aria-selected="false">
        Çok acil
      </button>
      <input aria-label="Title" />
    </div>,
  );
  return { option: view.getByRole('option'), field: view.getByRole('textbox') };
};

describe('an element a failed expect was given', () => {
  test('is named by its tag, its role and its words, in each of the matchers that say no', () => {
    const { option, field } = drawn();
    const named = '<button role="option"> "Çok acil"';
    for (const said of [
      saidBy(() => {
        expect(option).toBeNull();
      }),
      saidBy(() => {
        expect(option).toBeUndefined();
      }),
      saidBy(() => {
        expect(option).toBe(field);
      }),
      saidBy(() => {
        expect([option]).toContain(field);
      }),
    ]) {
      expect(said).toContain(named);
      expect(said.length).toBeLessThan(300);
    }
    expect(
      saidBy(() => {
        expect(option).toBe(field);
      }),
    ).toContain('<input> "Title"');
  });

  test('a text and the document are named too', () => {
    const { option } = drawn();
    expect(
      saidBy(() => {
        expect(option.firstChild).toBeNull();
      }),
    ).toContain('#text "Çok acil"');
    expect(
      saidBy(() => {
        expect(document).toBeNull();
      }),
    ).toContain('#document');
  });

  test('and still passes and fails as it did', () => {
    const { option, field } = drawn();
    expect(option).toBe(option);
    expect(option).not.toBe(field);
    expect(document.querySelector('nav')).toBeNull();
  });
});
