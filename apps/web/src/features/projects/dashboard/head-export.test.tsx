/** The Overview head's Export: its words and its name always, and a tooltip that says the name only where its glyph is alone. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { HeadExport } from './head-export';

installDom();

/** Runs `body` with every element laid out `width` wide: happy-dom lays nothing out. */
const drawnAt = async (width: number, body: () => Promise<void>): Promise<void> => {
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => width,
  });
  try {
    await body();
  } finally {
    if (measured !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', measured);
  }
};

describe('the head’s Export', () => {
  test('folded to its glyph, keeps its name, says it in a tooltip and still exports', async () => {
    await drawnAt(32, async () => {
      let asked = 0;
      const view = await renderApp(
        <HeadExport
          disabled={false}
          onClick={() => {
            asked += 1;
          }}
        />,
      );
      const button = view.getByRole('button', { name: 'Export' });
      await person().hover(button);
      expect((await view.findByRole('tooltip')).textContent).toBe('Export');
      await person().click(button);
      expect(asked).toBe(1);
    });
  });

  test('with its words drawn, has no tooltip to repeat them', async () => {
    await drawnAt(96, async () => {
      const view = await renderApp(<HeadExport disabled={false} onClick={() => undefined} />);
      await person().hover(view.getByRole('button', { name: 'Export' }));
      expect(view.queryByRole('tooltip')).toBeNull();
    });
  });
});
