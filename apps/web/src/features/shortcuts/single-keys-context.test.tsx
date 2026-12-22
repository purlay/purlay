/**
 * Where the single-key setting is held (D-453): read once, written on a change, shared with the page's other tabs, and never
 * worth a failure — a page whose storage refuses keeps the choice for as long as it is open.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { resetStorageNotes, type ClientStorage } from '../../data/browser-storage';
import { StorageProvider } from '../../data/storage-provider';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { singleKeysKey } from './single-keys';
import { SingleKeysProvider, useSingleKeys } from './single-keys-context';

installDom();

/** What the hook holds, and the gate asked at the moment of a press. */
const Probe = (): React.JSX.Element => {
  const { on, change, allowed, shown } = useSingleKeys();
  return (
    <div>
      <output aria-label="on">{String(on)}</output>
      <output aria-label="cap">{shown('C') ?? 'none'}</output>
      <output aria-label="chord">{shown('⌘K') ?? 'none'}</output>
      <button
        type="button"
        onClick={() => {
          change(!on);
        }}
      >
        toggle
      </button>
      <button
        type="button"
        onKeyDown={(event) => {
          event.currentTarget.dataset['ran'] = String(allowed(event.key));
        }}
      >
        press
      </button>
    </div>
  );
};

const draw = (storage: ClientStorage | null, userId = 'user-1'): ReturnType<typeof render> =>
  render(
    <StorageProvider storage={storage}>
      <SingleKeysProvider key={userId} userId={userId}>
        <Probe />
      </SingleKeysProvider>
    </StorageProvider>,
  );

const pressed = (view: ReturnType<typeof render>, key: string): string | undefined => {
  const button = view.getByRole('button', { name: 'press' });
  fireEvent.keyDown(button, { key });
  return button.dataset['ran'];
};

describe('the single-key setting', () => {
  test('with nothing kept, single keys are on and their caps are drawn', () => {
    const view = draw(memoryStorage());
    expect(view.getByLabelText('on').textContent).toBe('true');
    expect(view.getByLabelText('cap').textContent).toBe('C');
    expect(pressed(view, 'c')).toBe('true');
  });

  test('turned off: a letter is refused, a chord and Enter are not, and the cap is not drawn', () => {
    const storage = memoryStorage();
    const view = draw(storage);
    fireEvent.click(view.getByRole('button', { name: 'toggle' }));
    expect(view.getByLabelText('on').textContent).toBe('false');
    expect(pressed(view, 'c')).toBe('false');
    expect(pressed(view, '7')).toBe('false');
    expect(pressed(view, 'Enter')).toBe('true');
    expect(view.getByLabelText('cap').textContent).toBe('none');
    expect(view.getByLabelText('chord').textContent).toBe('⌘K');
    expect(storage.getItem(singleKeysKey('user-1'))).toBe('off');
  });

  test('kept per person: what one turned off is on for the next one to sign in here', () => {
    const storage = memoryStorage();
    storage.setItem(singleKeysKey('user-1'), 'off');
    expect(draw(storage, 'user-1').getAllByLabelText('on')[0]?.textContent).toBe('false');
    expect(draw(storage, 'user-2').getAllByLabelText('on')[1]?.textContent).toBe('true');
  });

  test('a change in another tab applies here', () => {
    const storage = memoryStorage();
    const view = draw(storage);
    storage.setItem(singleKeysKey('user-1'), 'off');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: singleKeysKey('user-1') }));
    });
    expect(view.getByLabelText('on').textContent).toBe('false');
    expect(pressed(view, 'c')).toBe('false');
  });

  test('a storage that refuses keeps the choice for the page and leaves a note', () => {
    resetStorageNotes();
    const refusing: ClientStorage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const view = draw(refusing);
    expect(view.getByLabelText('on').textContent).toBe('true');
    fireEvent.click(view.getByRole('button', { name: 'toggle' }));
    expect(view.getByLabelText('on').textContent).toBe('false');
    expect(document.documentElement.dataset['storageFailed']).toContain('single-keys-write');
  });

  test('with nothing above it, every key runs and nothing is kept', () => {
    const view = render(<Probe />);
    fireEvent.click(view.getByRole('button', { name: 'toggle' }));
    expect(view.getByLabelText('on').textContent).toBe('true');
    expect(pressed(view, 'c')).toBe('true');
  });
});
