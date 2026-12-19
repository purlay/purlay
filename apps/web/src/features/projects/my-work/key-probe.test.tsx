/**
 * My work's key column (`key-probe.tsx`): the probe sets out one of each key shape, and the column is the widest one's width,
 * rounded up so the widest key is never cut; a list with no key has no measured column.
 */
import { installDom } from '../../../testing/dom';
import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { render } from '@testing-library/react';
import { useKeyColumn } from './key-probe';

installDom();

/** Lays the probe out `width` px wide, as a browser would; jsdom lays nothing out. */
const layOut = (width: number): void => {
  spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: 0,
    width,
    height: 0,
    toJSON: () => ({}),
  });
};

afterEach(() => {
  mock.restore();
});

const Column = ({ keys }: { readonly keys: readonly string[] }): React.JSX.Element => {
  const column = useKeyColumn(keys);
  return (
    <div>
      {column.probe}
      <output>{column.width === null ? 'none' : String(column.width)}</output>
    </div>
  );
};

describe("My work's key column", () => {
  test('is the widest key, rounded up, and the probe draws one of each shape out of sight', () => {
    layOut(77.2);
    const view = render(<Column keys={['OBP-122', 'OBP-907', '', 'PLATFO-1']} />);
    expect(view.container.querySelector('output')?.textContent).toBe('78');
    const probe = view.container.querySelector('[aria-hidden="true"]');
    expect(probe?.className).toContain('invisible');
    expect([...(probe?.children ?? [])].map((shape) => shape.textContent)).toEqual([
      'OBP-000',
      'PLATFO-0',
    ]);
    view.unmount();
  });

  test('has no measured width while no row has a key', () => {
    layOut(77.2);
    const view = render(<Column keys={['', '']} />);
    expect(view.container.querySelector('output')?.textContent).toBe('none');
    view.unmount();
  });
});
