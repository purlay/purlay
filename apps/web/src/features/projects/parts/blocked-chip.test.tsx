/**
 * The Blocks chip is the quiet outline of the approved design: a frame in the pill's own edge, since a shadow class the
 * stylesheet does not define draws nothing and leaves bare text.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { BlocksChip } from './blocked-chip';

installDom();

const THEME = new URL('../../../../../../packages/tokens/src/generated/theme.css', import.meta.url);

describe('the Blocks chip', () => {
  test('wears a frame the stylesheet defines', async () => {
    const { container } = await renderApp(<BlocksChip count={2} />);
    const frame = [...(container.querySelector('[data-chip="blocks"]')?.classList ?? [])].filter(
      (name) => name.startsWith('shadow-'),
    );
    expect(frame).toHaveLength(1);
    expect(readFileSync(THEME, 'utf8')).toContain(`@utility ${frame[0] ?? ''} {`);
  });
});
