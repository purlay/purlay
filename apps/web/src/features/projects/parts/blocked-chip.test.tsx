/**
 * The Blocks chip is the quiet outline of the approved design: a frame in the neutral pill's edge, since a ring in a colour
 * the stylesheet does not define draws nothing and leaves bare text.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { useRef } from 'react';
import { readFileSync } from 'node:fs';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { useI18n } from '../../../i18n/i18n-provider';
import type { BlockedEntry, BlockerName } from '../blocking';
import {
  BlockedChip,
  BlockedTip,
  BlocksChip,
  blockedSentence,
  blocksSentence,
} from './blocked-chip';

installDom();

const THEME = new URL('../../../../../../packages/tokens/src/generated/theme.css', import.meta.url);

describe('the Blocks chip', () => {
  test('wears a frame the stylesheet defines: an inner ring in a colour the theme names (D-390)', async () => {
    const { container } = await renderApp(<BlocksChip count={2} />);
    const classes = [...(container.querySelector('[data-chip="blocks"]')?.classList ?? [])];
    expect(classes).toContain('inset-ring');
    const colour = classes
      .find((name) => name.startsWith('inset-ring-'))
      ?.slice('inset-ring-'.length);
    expect(colour).toBeDefined();
    expect(readFileSync(THEME, 'utf8')).toContain(`--color-${colour ?? ''}:`);
  });
});

const blocker = (n: number, project: string | null = null): BlockerName => ({
  id: `b${String(n)}`,
  key: `IZM-${String(n)}`,
  title: `Blocker ${String(n)}`,
  project,
});

const ENTRIES: ReadonlyMap<string, BlockedEntry> = new Map([
  ['one', { count: 1, first: blocker(1), names: [blocker(1)] }],
  [
    'many',
    {
      count: 5,
      first: blocker(1),
      names: [blocker(1), blocker(2, 'Depo'), blocker(3)],
    },
  ],
]);

/** A list with a Blocked chip per item and the one tooltip listening at its root. */
const List = (): React.JSX.Element => {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} data-testid="list">
      <BlockedChip itemId="one" count={1} />
      <BlockedChip itemId="many" count={5} />
      <BlockedChip itemId="gone" count={2} />
      <span data-testid="elsewhere">no chip</span>
      <BlockedTip root={root} entryOf={(itemId) => ENTRIES.get(itemId)} />
    </div>
  );
};

const tip = (container: HTMLElement): HTMLElement | null =>
  container.querySelector<HTMLElement>('[data-blocked-tooltip]');

const chipOf = (container: HTMLElement, itemId: string): HTMLElement => {
  const chip = container.querySelector<HTMLElement>(`[data-blocked-tip="${itemId}"]`);
  if (chip === null) throw new Error(`no chip ${itemId}`);
  return chip;
};

describe('the Blocked and Blocks chips', () => {
  test('Blocked says only that with one blocker, and the count with more; both are hidden from a screen reader', async () => {
    const { container } = await renderApp(
      <>
        <BlockedChip itemId="one" count={1} />
        <BlockedChip itemId="many" count={5} />
      </>,
    );
    const [single, several] = [...container.querySelectorAll('[data-chip="blocked"]')];
    expect(single?.textContent).toBe('Blocked');
    expect(several?.textContent).toBe('Blocked5');
    expect(single?.getAttribute('aria-hidden')).toBe('true');
    expect(chipOf(container, 'many')).toBe(several as HTMLElement);
  });

  test('Blocks says how many open items wait on the item', async () => {
    const { container } = await renderApp(<BlocksChip count={2} />);
    expect(container.querySelector('[data-chip="blocks"]')?.textContent).toBe('Blocks2');
  });

  test('a screen reader hears the first blocker and how many more, or how many the item holds back', async () => {
    let said: readonly string[] = [];
    const Probe = (): null => {
      const { t } = useI18n();
      said = [
        blockedSentence(t, 'IZM-1 Blocker 1', 1),
        blockedSentence(t, 'IZM-1 Blocker 1', 3),
        blocksSentence(t, 4),
      ];
      return null;
    };
    await renderApp(<Probe />);
    expect(said).toEqual([
      'Blocked by IZM-1 Blocker 1',
      'Blocked by IZM-1 Blocker 1 and 2 more',
      'Blocks 4 open items',
    ]);
  });
});

describe('the tooltip of a List or a Board', () => {
  test('names the first open blockers, their other project, and how many more, under the chip the pointer is over', async () => {
    const { container } = await renderApp(<List />);
    expect(tip(container)).toBeNull();
    const chip = chipOf(container, 'many');
    chip.getBoundingClientRect = (): DOMRect => new DOMRect(40, 100, 60, 20);
    act(() => {
      fireEvent.pointerOver(chip, { pointerType: 'mouse' });
    });
    const shown = tip(container);
    expect(shown?.getAttribute('aria-hidden')).toBe('true');
    expect(shown?.style.left).toBe('40px');
    // 4px under the chip's foot (100 + 20), the scale's step (D-387).
    expect(shown?.style.top).toBe('124px');
    expect(shown?.textContent).toContain('IZM-1 Blocker 1');
    expect(shown?.textContent).toContain('IZM-2 Blocker 2 (Depo)');
    expect(shown?.textContent).toContain('IZM-3 Blocker 3');
    expect(shown?.textContent).toContain('2 more');
  });

  test('says no "more" when the names are all the blockers there are', async () => {
    const { container } = await renderApp(<List />);
    act(() => {
      fireEvent.pointerOver(chipOf(container, 'one'), { pointerType: 'mouse' });
    });
    expect(tip(container)?.textContent).toContain('IZM-1 Blocker 1');
    expect(tip(container)?.textContent).not.toContain('more');
  });

  test('goes when the pointer moves off the chip, leaves the list, or the list scrolls', async () => {
    const { container, getByTestId } = await renderApp(<List />);
    const chip = chipOf(container, 'one');
    const over = (target: Element): void => {
      act(() => {
        fireEvent.pointerOver(target, { pointerType: 'mouse' });
      });
    };
    over(chip);
    expect(tip(container)).not.toBeNull();
    over(getByTestId('elsewhere'));
    expect(tip(container)).toBeNull();

    over(chip);
    act(() => {
      fireEvent.pointerLeave(getByTestId('list'));
    });
    expect(tip(container)).toBeNull();

    over(chip);
    act(() => {
      fireEvent.scroll(getByTestId('list'));
    });
    expect(tip(container)).toBeNull();
  });

  test('has nothing to say for a chip whose item is no longer blocked, nor for touch', async () => {
    const { container } = await renderApp(<List />);
    act(() => {
      fireEvent.pointerOver(chipOf(container, 'gone'), { pointerType: 'mouse' });
    });
    expect(tip(container)).toBeNull();
    act(() => {
      fireEvent.pointerOver(chipOf(container, 'one'), { pointerType: 'touch' });
    });
    expect(tip(container)).toBeNull();
  });
});
