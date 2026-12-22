import { installDom } from '../../../testing/dom';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { controlTextWidth, keptWidths, type TextMeasurer } from './control-text-width';
import { estimatedWidth } from './field-text';

installDom();

/** A measurer that counts what it is asked, each character 6 px wide. */
const counting = (): TextMeasurer & { readonly asked: string[] } => {
  const asked: string[] = [];
  return {
    asked,
    measureText: (text): { width: number } => {
      asked.push(text);
      return { width: text.length * 6 };
    },
  };
};

describe('keptWidths', () => {
  test('measures a text once the fonts have come, and keeps it', () => {
    const measurer = counting();
    const widthOf = keptWidths(
      () => measurer,
      () => true,
    );
    expect(widthOf('Kamu')).toBe(24);
    expect(widthOf('Kamu')).toBe(24);
    expect(measurer.asked).toEqual(['Kamu']);
  });

  test('measures again until the fonts have come, so a fallback face’s width never sticks', () => {
    const measurer = counting();
    let settled = false;
    const widthOf = keptWidths(
      () => measurer,
      () => settled,
    );
    widthOf('Özel');
    widthOf('Özel');
    settled = true;
    widthOf('Özel');
    widthOf('Özel');
    expect(measurer.asked).toEqual(['Özel', 'Özel', 'Özel']);
  });

  test('gives the estimate per character where there is nothing to measure on', () => {
    const widthOf = keptWidths(
      () => null,
      () => true,
    );
    expect(widthOf('Kurumsal')).toBe(estimatedWidth('Kurumsal'));
  });
});

describe('controlTextWidth', () => {
  let styles: { mockRestore: () => void } | undefined;
  afterEach(() => {
    styles?.mockRestore();
    Reflect.deleteProperty(document, 'fonts');
  });

  test('is the estimate while the page has no type tokens, then measures in the cells’ type at the regular weight once it has', () => {
    const font: string[] = [];
    const measuring = {
      set font(value: string) {
        font.push(value);
      },
      measureText: (text: string): { width: number } => ({ width: text.length * 7 }),
    };
    // The test page has no canvas: one that measures each character 7 px wide stands in.
    const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => measuring) as unknown as HTMLCanvasElement['getContext'],
    );
    try {
      expect(controlTextWidth('Bireysel')).toBe(estimatedWidth('Bireysel'));
      // The test page computes no custom properties, so the type's tokens are read as a browser's would give them.
      const tokens = { '--text-control-size': '13px', '--text-control-family': 'Inter' } as const;
      styles = spyOn(globalThis, 'getComputedStyle').mockImplementation(
        () =>
          ({
            getPropertyValue: (name: string) =>
              name in tokens ? tokens[name as keyof typeof tokens] : '',
          }) as unknown as CSSStyleDeclaration,
      );
      // Nor has it the page's font set: here its fonts have come.
      Object.defineProperty(document, 'fonts', { value: { status: 'loaded' }, configurable: true });
      expect(controlTextWidth('KOBİ')).toBe(28);
      expect(font).toEqual(['400 13px Inter']);
    } finally {
      getContext.mockRestore();
    }
  });
});
