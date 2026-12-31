/** "Create and add another": drawn whole at a desk, by its end on a phone, and named whole on both (#3048). */
import { describe, expect, test } from 'bun:test';
import { render, waitFor } from '@testing-library/react';
import { en } from '../../i18n/catalogue/en';
import { I18nProvider } from '../../i18n/i18n-provider';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { AnotherWords } from './new-item-another';
import { onPhone } from './testing/idea-screen-world';

installDom();

const WHOLE = en['projects.newItem.createAnother'];

const drawn = async (): Promise<HTMLElement> => {
  const view = render(
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <button type="button">
        <AnotherWords />
      </button>
    </I18nProvider>,
  );
  return await waitFor(() => view.getByRole('button', { name: WHOLE }));
};

describe('create and add another', () => {
  test('is drawn whole at a desk', async () => {
    expect((await drawn()).textContent).toBe(WHOLE);
  });

  test('is drawn by its end on a phone, its name still whole', async () => {
    await onPhone(async () => {
      const button = await drawn();
      expect(button.querySelector('[aria-hidden]')?.textContent).toBe(
        en['projects.newItem.createAnotherShort'],
      );
    });
  });
});
