import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { showFocusedScroller } from './work-page';

installDom();

describe('a list the keys reach into, on a page that scrolls (#1875)', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  /** A page holding a box that scrolls (or only clips) and a row in it, focused by the keyboard or not. */
  const scene = ({
    overflowY = 'auto',
    tall = 900,
    keys = true,
  }: {
    readonly overflowY?: string;
    readonly tall?: number;
    readonly keys?: boolean;
  }): { readonly shown: string[]; readonly focus: () => void } => {
    const page = document.createElement('div');
    const list = document.createElement('div');
    const row = document.createElement('div');
    list.append(row);
    page.append(list);
    document.body.append(page);
    list.style.overflowY = overflowY;
    Object.defineProperty(list, 'clientHeight', { value: 300 });
    Object.defineProperty(list, 'scrollHeight', { value: tall });
    Object.defineProperty(row, 'matches', {
      value: (selector: string): boolean => selector === ':focus-visible' && keys,
    });
    const shown: string[] = [];
    list.scrollIntoView = (to): void => {
      shown.push(typeof to === 'object' ? String(to.block) : '');
    };
    return {
      shown,
      focus: (): void => {
        showFocusedScroller({ target: row, currentTarget: page });
      },
    };
  };

  test('the whole list is brought into the page', () => {
    const { shown, focus } = scene({});
    focus();
    expect(shown).toEqual(['nearest']);
  });

  test('a pointer’s focus moves nothing', () => {
    const { shown, focus } = scene({ keys: false });
    focus();
    expect(shown).toEqual([]);
  });

  test('a box that holds all it has, or that only clips, is left where it is', () => {
    for (const one of [{ tall: 300 }, { overflowY: 'hidden' }]) {
      const { shown, focus } = scene(one);
      focus();
      expect(shown).toEqual([]);
    }
  });
});
