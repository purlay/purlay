/**
 * Toasts: arriving, leaving by themselves, waiting while they are read, and the
 * action that takes the thing back. Time is the fake schedule's, so "six seconds
 * later" is one function call.
 */
import { installDom } from '../testing/dom';
import { describe, expect, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { expectNoAxeViolations } from '../testing/axe';
import { fakeSchedule } from '../testing/fakes';
import { expectFocusOn } from '../testing/focus';
import { renderApp } from '../testing/render';
import { person } from '../testing/user';
import { Button } from './button';
import { Main } from './main';
import { TooltipProvider } from './tooltip';
import { TOAST_DURATION_MS, Toaster, ToastProvider, createToastStore, useToast } from './toast';

installDom();

const Page = ({
  onUndo,
  durationMs,
}: {
  readonly onUndo?: () => void;
  readonly durationMs?: number;
}): React.JSX.Element => {
  const { show } = useToast();
  return (
    <div>
      <Button
        onClick={() => {
          show({
            message: 'Pasted text became a code block',
            ...(onUndo === undefined ? {} : { actionLabel: 'Undo', onAction: onUndo }),
            ...(durationMs === undefined ? {} : { durationMs }),
          });
        }}
      >
        paste
      </Button>
      <Toaster dismissLabel="Dismiss" />
    </div>
  );
};

describe('the live region', () => {
  test('exists before any toast does, so the first one is announced', async () => {
    const { getByRole } = await renderApp(<Page />);
    expect(getByRole('status').textContent).toBe('');
  });
});

describe('a toast', () => {
  test('clear takes every toast and its clock away', () => {
    const clock = fakeSchedule();
    const store = createToastStore(clock.schedule);
    store.getState().show({ message: 'One' });
    store.getState().show({ message: 'Two' });
    store.getState().clear();
    expect(store.getState().toasts).toEqual([]);
    expect(clock.pending()).toBe(0);
  });

  test('held, every clock stands still, a new toast’s too; let go, each runs again from its full time', () => {
    const clock = fakeSchedule();
    const store = createToastStore(clock.schedule);
    const words = (): string[] => store.getState().toasts.map((toast) => toast.message);
    store.getState().show({ message: 'Before' });
    const read = store.getState().show({ message: 'Read' });
    store.getState().pause(read);
    clock.advance(TOAST_DURATION_MS - 1);
    store.getState().hold(true);
    store.getState().show({ message: 'During', tone: 'error' });
    clock.advance(10 * TOAST_DURATION_MS);
    expect(words()).toEqual(['Before', 'Read', 'During']);
    store.getState().hold(false);
    clock.advance(TOAST_DURATION_MS - 1);
    // Told again what it knows, it starts no clock over.
    store.getState().hold(false);
    expect(words()).toEqual(['Before', 'Read', 'During']);
    clock.advance(1);
    // The one being read is held by its reader still.
    expect(words()).toEqual(['Read']);
  });

  test('a press on its button moves no focus, so what is being written in keeps it', async () => {
    const { getByRole } = await renderApp(<Page onUndo={mock()} />);
    await person().click(getByRole('button', { name: 'paste' }));
    // `false`: the default, which is what takes the focus, was prevented.
    expect(fireEvent.mouseDown(getByRole('button', { name: 'Undo' }))).toBe(false);
  });

  test('a press on its words is left alone, so they can be selected', async () => {
    const { getByRole, getByText } = await renderApp(<Page onUndo={mock()} />);
    await person().click(getByRole('button', { name: 'paste' }));
    const words = getByText('Undo', { selector: 'button' })
      .closest('[data-toast]')
      ?.querySelector('span');
    expect(words).toBeDefined();
    expect(fireEvent.mouseDown(words as Element)).toBe(true);
  });

  test('beside an open dialog a press on its words moves no focus either', async () => {
    const { getByRole, getByText } = await renderApp(
      <>
        <Page onUndo={mock()} />
        <div role="dialog" data-state="open" />
      </>,
    );
    await person().click(getByRole('button', { name: 'paste', hidden: true }));
    const words = getByText('Undo', { selector: 'button' })
      .closest('[data-toast]')
      ?.querySelector('span');
    expect(fireEvent.mouseDown(words as Element)).toBe(false);
  });

  test.each(['Undo', 'Dismiss'])(
    '%s gives the focus back to where it came from, never to the page',
    async (name) => {
      const { getByRole } = await renderApp(<Page onUndo={mock()} />);
      const paste = getByRole('button', { name: 'paste' });
      await person().click(paste);
      act(() => {
        paste.focus();
      });
      const button = getByRole('button', { name });
      act(() => {
        button.focus();
      });
      fireEvent.click(button);
      expectFocusOn(paste);
    },
  );

  test('a replacement message stays one keyboard target and keeps its reading pause', () => {
    const clock = fakeSchedule();
    const store = createToastStore(clock.schedule);
    const first = store.getState().show({ tag: 'conversation', title: 'Alice', message: 'First' });
    const other = store.getState().show({ tag: 'other', message: 'Another conversation' });
    store.getState().pause(first);
    const next = store.getState().show({ tag: 'conversation', title: 'Alice', message: 'Second' });
    expect(next).toBe(first);
    expect(store.getState().toasts.map((toast) => toast.id)).toEqual([first, other]);
    expect(store.getState().toasts[0]?.message).toBe('Second');
    expect(clock.pending()).toBe(1);
    store.getState().resume(first);
    expect(clock.pending()).toBe(2);
  });
  test('appears in the live region', async () => {
    const { getByRole } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    expect(getByRole('status').textContent).toContain('Pasted text became a code block');
  });

  test('leaves by itself after its duration, and not before', async () => {
    const { getByRole, world } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    act(() => {
      world.timers.advance(TOAST_DURATION_MS - 1);
    });
    expect(getByRole('status').textContent).toContain('Pasted');
    act(() => {
      world.timers.advance(1);
    });
    expect(getByRole('status').textContent).toBe('');
  });

  test('a toast can ask for longer', async () => {
    const { getByRole, world } = await renderApp(<Page durationMs={20_000} />);
    await person().click(getByRole('button', { name: 'paste' }));
    act(() => {
      world.timers.advance(TOAST_DURATION_MS);
    });
    expect(getByRole('status').textContent).toContain('Pasted');
    act(() => {
      world.timers.advance(20_000);
    });
    expect(getByRole('status').textContent).toBe('');
  });

  test('waits while it is being read, then starts again from the full duration', async () => {
    const { getByRole, world, getByText } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    const toast = getByText('Pasted text became a code block').parentElement;
    if (toast === null) throw new Error('the toast has a container');
    fireEvent.pointerEnter(toast);
    expect(world.timers.pending()).toBe(0);
    act(() => {
      world.timers.advance(TOAST_DURATION_MS * 3);
    });
    expect(getByRole('status').textContent).toContain('Pasted');
    fireEvent.pointerLeave(toast);
    expect(world.timers.pending()).toBe(1);
    act(() => {
      world.timers.advance(TOAST_DURATION_MS);
    });
    expect(getByRole('status').textContent).toBe('');
  });

  test('waits while it has focus, too', async () => {
    const { getByRole, world } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    act(() => {
      getByRole('button', { name: 'Dismiss' }).focus();
    });
    expect(world.timers.pending()).toBe(0);
    act(() => {
      getByRole('button', { name: 'Dismiss' }).blur();
    });
    expect(world.timers.pending()).toBe(1);
  });

  test('its action runs and takes the toast with it', async () => {
    const onUndo = mock(() => undefined);
    const { getByRole } = await renderApp(<Page onUndo={onUndo} />);
    await person().click(getByRole('button', { name: 'paste' }));
    await person().click(getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(getByRole('status').textContent).toBe('');
  });

  test('a second action is drawn before the action, and either takes the toast with it', async () => {
    const onEdit = mock(() => undefined);
    const onUndo = mock(() => undefined);
    const Two = (): React.JSX.Element => {
      const { show } = useToast();
      return (
        <div>
          <Button
            onClick={() => {
              show({
                message: 'F-59 saved',
                firstActionLabel: 'Edit',
                onFirstAction: onEdit,
                actionLabel: 'Undo',
                onAction: onUndo,
              });
            }}
          >
            save
          </Button>
          <Toaster dismissLabel="Dismiss" />
        </div>
      );
    };
    const { getByRole } = await renderApp(<Two />);
    await person().click(getByRole('button', { name: 'save' }));
    const names = Array.from(getByRole('status').querySelectorAll('button')).map(
      (button) => button.textContent,
    );
    expect(names).toEqual(['Edit', 'Undo', '']);
    await person().click(getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
    expect(getByRole('status').textContent).toBe('');
  });

  test('dismisses with its button, and with Escape from inside it', async () => {
    const { getByRole } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    await person().click(getByRole('button', { name: 'Dismiss' }));
    expect(getByRole('status').textContent).toBe('');
    await person().click(getByRole('button', { name: 'paste' }));
    act(() => {
      getByRole('button', { name: 'Dismiss' }).focus();
    });
    await person().keyboard('{Escape}');
    expect(getByRole('status').textContent).toBe('');
  });

  test('another key does not dismiss it', async () => {
    const { getByRole } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    act(() => {
      getByRole('button', { name: 'Dismiss' }).focus();
    });
    await person().keyboard('{Shift}');
    expect(getByRole('status').textContent).toContain('Pasted');
  });

  test('several stack in the order they came', async () => {
    const { getByRole } = await renderApp(<Page />);
    await person().click(getByRole('button', { name: 'paste' }));
    await person().click(getByRole('button', { name: 'paste' }));
    expect(getByRole('status').querySelectorAll(':scope > div > div')).toHaveLength(2);
  });

  test('passes the accessibility audit, with an action', async () => {
    const { getByRole, container } = await renderApp(<Page onUndo={() => undefined} />);
    await person().click(getByRole('button', { name: 'paste' }));
    await expectNoAxeViolations(container);
  });
});

describe('a toast that opens what it is about', () => {
  test('says its shorter message for a narrow window beside the whole one, and its one button is named', async () => {
    const onAction = mock(() => undefined);
    const Opening = ({ brief }: { readonly brief?: string }): React.JSX.Element => {
      const { show } = useToast();
      return (
        <div>
          <Button
            onClick={() => {
              show({
                title: 'Alice',
                message: 'Alice wrote to you',
                opens: true,
                ...(brief === undefined ? {} : { brief }),
                actionLabel: 'Open conversation',
                onAction,
              });
            }}
          >
            tell
          </Button>
          <Toaster dismissLabel="Dismiss" />
        </div>
      );
    };
    const { getByRole, queryByText, unmount } = await renderApp(<Opening brief="Wrote to you" />);
    await person().click(getByRole('button', { name: 'tell' }));
    expect(queryByText('Alice wrote to you')?.className).toContain('max-narrow:hidden');
    expect(queryByText('Wrote to you')?.className).toContain('max-narrow:block');
    await person().click(getByRole('button', { name: 'Open conversation' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(getByRole('status').textContent).toBe('');
    unmount();

    const plain = await renderApp(<Opening />);
    await person().click(plain.getByRole('button', { name: 'tell' }));
    expect(plain.queryByText('Alice wrote to you')?.className).not.toContain('max-narrow:hidden');
  });
});

describe('an error said again', () => {
  for (const opens of [false, true])
    test(`is new words in the same toast, so it is heard again, and Close keeps the focus${opens ? ', for one that opens' : ''}`, async () => {
      let again = (): void => undefined;
      const Failing = (): React.JSX.Element => {
        const { show } = useToast();
        again = (): void => {
          show({ message: 'Check your connection.', tone: 'error', ...(opens ? { opens } : {}) });
        };
        return <Toaster dismissLabel="Dismiss" />;
      };
      const { getByRole, getByText } = await renderApp(<Failing />);
      act(again);
      const before = getByText('Check your connection.');
      const close = getByRole('button', { name: 'Dismiss' });
      act(() => {
        close.focus();
      });
      act(again);
      expect(getByRole('button', { name: 'Dismiss' })).toBe(close);
      expect(getByText('Check your connection.')).not.toBe(before);
      expectFocusOn(close);
    });
});

describe('beside an open dialog', () => {
  const Beside = ({
    onOutside,
  }: {
    readonly onOutside: (event: Event) => void;
  }): React.JSX.Element => {
    const { show } = useToast();
    return (
      <div>
        <div role="dialog" aria-label="Sheet" data-state="open">
          <button
            type="button"
            onClick={() => {
              show({ message: 'Saved', actionLabel: 'Undo', onAction: () => undefined });
            }}
          >
            first
          </button>
          <button type="button">last</button>
        </div>
        <Toaster dismissLabel="Dismiss" />
        <button
          type="button"
          ref={() => {
            document.addEventListener('pointerdown', onOutside);
            document.addEventListener('focusin', onOutside);
            return (): void => {
              document.removeEventListener('pointerdown', onOutside);
              document.removeEventListener('focusin', onOutside);
            };
          }}
        >
          page
        </button>
      </div>
    );
  };

  test('a press and a focus in a toast are not the dialog’s to hear, and one on the page is', async () => {
    const heard = mock<(event: Event) => void>();
    const { getByRole } = await renderApp(<Beside onOutside={heard} />);
    await person().click(getByRole('button', { name: 'first' }));
    heard.mockClear();
    fireEvent.pointerDown(getByRole('button', { name: 'Undo' }));
    act(() => {
      getByRole('button', { name: 'Undo' }).focus();
    });
    expect(heard).not.toHaveBeenCalled();
    fireEvent.pointerDown(getByRole('button', { name: 'page' }));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('an action that goes somewhere is a press outside the dialog, which closes its own way; an Undo is not', async () => {
    const heard = mock<(event: Event) => void>();
    const goes = mock(() => undefined);
    const Going = (): React.JSX.Element => {
      const { show } = useToast();
      return (
        <div>
          <div role="dialog" aria-label="Sheet" data-state="open" />
          <Button
            onClick={() => {
              show({ message: 'Told', actionLabel: 'Stay', onAction: goes });
              show({
                message: 'Told',
                actionLabel: 'Go',
                onAction: () => {
                  window.history.pushState(null, '', '#there');
                },
              });
            }}
          >
            tell
          </Button>
          <Toaster dismissLabel="Dismiss" />
        </div>
      );
    };
    const { getByRole } = await renderApp(<Going />);
    await person().click(getByRole('button', { name: 'tell' }));
    document.addEventListener('pointerdown', heard);
    try {
      fireEvent.click(getByRole('button', { name: 'Stay' }));
      expect(goes).toHaveBeenCalledTimes(1);
      expect(heard).not.toHaveBeenCalled();
      fireEvent.click(getByRole('button', { name: 'Go' }));
      expect(heard).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('pointerdown', heard);
    }
  });

  test('Escape in the toast puts it away and gives the focus back, unheard by the dialog', async () => {
    const heard = mock<(event: Event) => void>();
    const { getByRole } = await renderApp(<Beside onOutside={() => undefined} />);
    const last = getByRole('button', { name: 'last' });
    await person().click(getByRole('button', { name: 'first' }));
    act(() => {
      last.focus();
    });
    act(() => {
      getByRole('button', { name: 'Undo' }).focus();
    });
    document.addEventListener('keydown', heard);
    fireEvent.keyDown(getByRole('button', { name: 'Undo' }), { key: 'Escape' });
    document.removeEventListener('keydown', heard);
    expect(heard).not.toHaveBeenCalled();
    expect(getByRole('status').textContent).toBe('');
    expectFocusOn(last);
  });
});

describe('the store', () => {
  test('hands out ids that are never reused', () => {
    const { schedule } = fakeSchedule();
    const store = createToastStore(schedule);
    const first = store.getState().show({ message: 'a' });
    store.getState().dismiss(first);
    expect(store.getState().show({ message: 'b' })).toBeGreaterThan(first);
  });

  test('dismissing a toast that is already gone does nothing', () => {
    const { schedule } = fakeSchedule();
    const store = createToastStore(schedule);
    store.getState().dismiss(99);
    expect(store.getState().toasts).toEqual([]);
  });

  test('resuming a toast that is gone starts no timer', () => {
    const fake = fakeSchedule();
    const store = createToastStore(fake.schedule);
    store.getState().resume(7);
    expect(fake.pending()).toBe(0);
  });

  test('an action needs both a label and a handler, or it is not offered', () => {
    const { schedule } = fakeSchedule();
    const store = createToastStore(schedule);
    store.getState().show({ message: 'a', actionLabel: 'Undo' });
    store.getState().show({ message: 'b', onAction: () => undefined });
    expect(store.getState().toasts.map((toast) => toast.action)).toEqual([null, null]);
  });

  test('so does the second action, and a toast without one has none', () => {
    const { schedule } = fakeSchedule();
    const store = createToastStore(schedule);
    store.getState().show({ message: 'a', firstActionLabel: 'Edit' });
    store.getState().show({ message: 'b', onFirstAction: () => undefined });
    store.getState().show({ message: 'c' });
    expect(store.getState().toasts.map((toast) => toast.firstAction)).toEqual([null, null, null]);
  });
});

describe('a stack with little room', () => {
  const low = (
    room: number,
  ): {
    readonly store: ReturnType<typeof createToastStore>;
    readonly clock: ReturnType<typeof fakeSchedule>;
    readonly drawn: () => readonly string[];
    readonly waiting: () => readonly string[];
  } => {
    const clock = fakeSchedule();
    const store = createToastStore(clock.schedule);
    store.getState().fit(room);
    return {
      store,
      clock,
      drawn: () => store.getState().toasts.map(({ message }) => message),
      waiting: () => store.getState().waiting.map(({ message }) => message),
    };
  };
  const undo = { actionLabel: 'Undo', onAction: (): void => undefined };

  test('one drawn stays, held or not; the next wait their turn and have their whole time from then', () => {
    const { store, clock, drawn, waiting } = low(1);
    const first = store.getState().show({ message: 'One' });
    store.getState().pause(first);
    store.getState().show({ message: 'Two', durationMs: 12_000, ...undo });
    store.getState().show({ message: 'Three' });
    expect([drawn(), waiting()]).toEqual([['One'], ['Two', 'Three']]);
    clock.advance(60_000);
    expect(drawn()).toEqual(['One']);
    store.getState().resume(first);
    clock.advance(TOAST_DURATION_MS);
    expect([drawn(), waiting()]).toEqual([['Two'], ['Three']]);
    clock.advance(11_999);
    expect(drawn()).toEqual(['Two']);
    clock.advance(1);
    expect([drawn(), waiting()]).toEqual([['Three'], []]);
  });

  test('less room takes none away, and more brings those waiting', () => {
    const { store, drawn, waiting } = low(2);
    for (const message of ['One', 'Two', 'Three', 'Four']) store.getState().show({ message });
    store.getState().fit(1);
    expect([drawn(), waiting()]).toEqual([
      ['One', 'Two'],
      ['Three', 'Four'],
    ]);
    store.getState().fit(Infinity);
    expect([drawn(), waiting()]).toEqual([['One', 'Two', 'Three', 'Four'], []]);
  });

  test('those of one group take the room of one card, and another waits behind them (#2591)', () => {
    const { store, drawn, waiting } = low(1);
    for (const message of ['One', 'Two']) store.getState().show({ message, group: 'offers' });
    store.getState().show({ message: 'Other' });
    expect([drawn(), waiting()]).toEqual([['One', 'Two'], ['Other']]);
  });

  test('an error waits for nothing, nor does a waiting one that turned into an error', () => {
    const { store, drawn, waiting } = low(1);
    store.getState().show({ message: 'One' });
    const saving = store.getState().show({ message: 'Saving', tag: 'save' });
    store.getState().show({ message: 'Three' });
    expect(store.getState().show({ message: 'Refused', tag: 'save', tone: 'error' })).toBe(saving);
    expect([drawn(), waiting()]).toEqual([['One', 'Refused'], ['Three']]);
  });

  test('at most three are drawn however many errors come: the oldest goes, but not one being read', () => {
    const { store, clock, drawn } = low(1);
    const first = store.getState().show({ message: 'First', ...undo });
    store.getState().pause(first);
    for (const message of ['One', 'Two', 'Three', 'Four'])
      store.getState().show({ message, tone: 'error' });
    expect(drawn()).toEqual(['First', 'Three', 'Four']);
    // Those gone took their clocks with them.
    expect(clock.pending()).toBe(2);
  });

  test('under a menu none makes way; once it has gone the oldest that can be missed does, never an Undo', () => {
    const { store, clock, drawn } = low(1);
    store.getState().show({ message: 'Moved', durationMs: 12_000, ...undo });
    store.getState().hold(true);
    for (const message of ['One', 'Two', 'Three'])
      store.getState().show({ message, tone: 'error' });
    expect(drawn()).toEqual(['Moved', 'One', 'Two', 'Three']);
    store.getState().hold(false);
    expect(drawn()).toEqual(['Moved', 'Two', 'Three']);
    clock.advance(11_999);
    expect(drawn()).toEqual(['Moved']);
    clock.advance(1);
    expect(drawn()).toEqual([]);
  });

  test('at a desk no error is taken away by the store', () => {
    const { store, drawn } = low(Infinity);
    for (const message of ['One', 'Two', 'Three', 'Four'])
      store.getState().show({ message, tone: 'error' });
    expect(drawn()).toHaveLength(4);
  });

  test('an error said again in the same words renews the one there, with its whole time', () => {
    const { store, clock, drawn } = low(3);
    const offline = { message: 'Check your connection', tone: 'error' } as const;
    const first = store.getState().show(offline);
    clock.advance(TOAST_DURATION_MS - 1);
    expect(store.getState().show(offline)).toBe(first);
    clock.advance(TOAST_DURATION_MS - 1);
    expect(drawn()).toEqual(['Check your connection']);
    clock.advance(1);
    expect(drawn()).toEqual([]);
  });

  test('errors that differ in what they quote or offer stay apart', () => {
    const { store, drawn } = low(Infinity);
    const refused = { message: 'Refused', tone: 'error' } as const;
    store.getState().show({ ...refused, detail: 'Request ID 1' });
    store.getState().show({ ...refused, detail: 'Request ID 2' });
    store.getState().show({ ...refused, ...undo });
    store.getState().show({ ...refused, ...undo });
    store.getState().show({ ...refused, title: 'Alice' });
    expect(drawn()).toHaveLength(5);
  });

  test('of what can be missed the three newest wait; one with an Undo is never dropped', () => {
    const { store, waiting } = low(1);
    store.getState().show({ message: 'Drawn' });
    store.getState().show({ message: 'Deleted', ...undo });
    store.getState().show({ message: 'Alice', opens: true, ...undo });
    for (const message of ['One', 'Two', 'Three']) store.getState().show({ message });
    expect(waiting()).toEqual(['Deleted', 'One', 'Two', 'Three']);
  });

  describe('beside one that waits for the person', () => {
    const offer = { ...undo, closeLabel: 'Close' };

    test('it takes no place: the next is drawn beside it, before it or after', () => {
      const { store, drawn, waiting } = low(1);
      store.getState().show({ message: 'Theirs', ...offer });
      store.getState().show({ message: 'Moved', ...undo });
      store.getState().show({ message: 'Next' });
      expect([drawn(), waiting()]).toEqual([['Theirs', 'Moved'], ['Next']]);
      store.getState().clear();
      store.getState().show({ message: 'Moved', ...undo });
      store.getState().show({ message: 'Next' });
      store.getState().show({ message: 'Theirs', ...offer });
      expect([drawn(), waiting()]).toEqual([['Moved', 'Theirs'], ['Next']]);
    });

    test('a second one waits for the first, unmissed, and keeps no other waiting', () => {
      const { store, drawn, waiting } = low(1);
      const first = store.getState().show({ message: 'Theirs', closeLabel: 'Close' });
      store.getState().show({ message: 'Theirs too', closeLabel: 'Close' });
      for (const message of ['One', 'Two', 'Three', 'Four', 'Five'])
        store.getState().show({ message });
      expect([drawn(), waiting()]).toEqual([
        ['Theirs', 'One'],
        ['Theirs too', 'Three', 'Four', 'Five'],
      ]);
      store.getState().dismiss(first);
      expect(drawn()).toEqual(['One', 'Theirs too']);
    });

    test('errors neither wait for it nor take it away, and three of them stand beside it', () => {
      const { store, drawn } = low(1);
      store.getState().show({ message: 'Theirs', closeLabel: 'Close' });
      for (const message of ['One', 'Two', 'Three'])
        store.getState().show({ message, tone: 'error' });
      expect(drawn()).toEqual(['Theirs', 'One', 'Two', 'Three']);
      store.getState().show({ message: 'Four', tone: 'error' });
      expect(drawn()).toEqual(['Theirs', 'Two', 'Three', 'Four']);
    });

    test('nor does a menu that covered them, and it has no time to run once the menu has gone', () => {
      const { store, clock, drawn } = low(1);
      store.getState().show({ message: 'Theirs', closeLabel: 'Close' });
      store.getState().hold(true);
      for (const message of ['One', 'Two', 'Three', 'Four'])
        store.getState().show({ message, tone: 'error' });
      store.getState().hold(false);
      expect(drawn()).toEqual(['Theirs', 'Two', 'Three', 'Four']);
      clock.advance(60_000);
      expect(drawn()).toEqual(['Theirs']);
    });
  });

  test('one waiting is replaced where it waits, put away by its id, and gone with the rest', () => {
    const { store, clock, drawn, waiting } = low(1);
    store.getState().show({ message: 'Drawn' });
    const alice = store.getState().show({ message: 'Alice', tag: 'alice' });
    store.getState().show({ message: 'Bob' });
    expect(store.getState().show({ message: 'Alice again', tag: 'alice' })).toBe(alice);
    expect(waiting()).toEqual(['Alice again', 'Bob']);
    store.getState().dismiss(alice);
    expect(waiting()).toEqual(['Bob']);
    store.getState().clear();
    expect([drawn(), waiting(), clock.pending()]).toEqual([[], [], 0]);
  });
});

describe('the hooks', () => {
  test('refuse to work without a provider', () => {
    // React reports the error it throws; the test asserts the throw.
    const logged = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => render(<Page />)).toThrow('<ToastProvider>');
    } finally {
      logged.mockRestore();
    }
  });

  test('the provider uses the browser’s timers when given none', async () => {
    const { getByRole } = render(
      <TooltipProvider>
        <ToastProvider>
          <Page />
        </ToastProvider>
      </TooltipProvider>,
    );
    await person().click(getByRole('button', { name: 'paste' }));
    expect(getByRole('status').textContent).toContain('Pasted');
  });
});

describe('a toast taken away with the focus in it, by whoever said it (#2499)', () => {
  let take: () => void = () => undefined;
  const Owner = (): React.JSX.Element => {
    const { show, dismiss } = useToast();
    return (
      <Button
        onClick={() => {
          const id = show({ message: 'Read elsewhere', actionLabel: 'Open', onAction: mock() });
          take = (): void => {
            dismiss(id);
          };
        }}
      >
        say
      </Button>
    );
  };
  const screen = (withOpener: boolean): React.JSX.Element => (
    <TooltipProvider>
      <ToastProvider>
        <Main>{withOpener ? <Owner /> : null}</Main>
        <Toaster dismissLabel="Dismiss" />
      </ToastProvider>
    </TooltipProvider>
  );

  test('gives the focus back where it came from', () => {
    const { getByRole } = render(screen(true));
    const say = getByRole('button', { name: 'say' });
    fireEvent.click(say);
    act(() => {
      say.focus();
    });
    act(() => {
      getByRole('button', { name: 'Open' }).focus();
    });
    act(() => {
      take();
    });
    expectFocusOn(say);
  });

  test('with that place gone too, gives it to the page’s own area, never to the body', () => {
    const { getByRole, rerender } = render(screen(true));
    const say = getByRole('button', { name: 'say' });
    fireEvent.click(say);
    act(() => {
      say.focus();
    });
    act(() => {
      getByRole('button', { name: 'Open' }).focus();
    });
    rerender(screen(false));
    act(() => {
      take();
    });
    expectFocusOn(getByRole('main'));
  });

  test('with that place gone, gives it to what had the focus in the layers under, as a window does', () => {
    const withPicker = (open: boolean): React.JSX.Element => (
      <>
        {screen(true)}
        {open ? (
          <div role="dialog" data-state="open" aria-label="Picker">
            <Button>pick</Button>
          </div>
        ) : null}
      </>
    );
    const { getByRole, rerender } = render(withPicker(true));
    const say = getByRole('button', { name: 'say' });
    fireEvent.click(say);
    act(() => {
      say.focus();
    });
    act(() => {
      getByRole('button', { name: 'pick' }).focus();
    });
    act(() => {
      getByRole('button', { name: 'Open' }).focus();
    });
    rerender(withPicker(false));
    act(() => {
      take();
    });
    expectFocusOn(say);
  });

  /** The place gone while a panel covers the page: the page's area is under it, so the focus belongs to the panel. */
  const goneUnderAPanel = (tabIndex: number | undefined): ReturnType<typeof render> => {
    const covered = (withOpener: boolean): React.JSX.Element => (
      <>
        {screen(withOpener)}
        <div role="dialog" aria-modal="true" aria-label="Panel" tabIndex={tabIndex}>
          <Button>Close the panel</Button>
        </div>
      </>
    );
    const view = render(covered(true));
    const say = view.getByRole('button', { name: 'say' });
    fireEvent.click(say);
    act(() => {
      say.focus();
    });
    act(() => {
      view.getByRole('button', { name: 'Open' }).focus();
    });
    view.rerender(covered(false));
    act(() => {
      take();
    });
    return view;
  };

  test('under a panel that covers the page, gives it to the panel', () => {
    expectFocusOn(goneUnderAPanel(-1).getByRole('dialog'));
  });

  test('enters a covering panel that takes no focus itself at its first stop', () => {
    expectFocusOn(goneUnderAPanel(undefined).getByRole('button', { name: 'Close the panel' }));
  });
});

test('an error leads with its glyph, which a screen reader is not told; other words have none (#3012)', async () => {
  const Says = (): React.JSX.Element => {
    const { show } = useToast();
    return (
      <div>
        <Button
          onClick={() => {
            show({ message: 'Copied' });
            show({ message: 'Not sent', tone: 'error' });
          }}
        >
          say
        </Button>
        <Toaster dismissLabel="Dismiss" />
      </div>
    );
  };
  const view = await renderApp(<Says />);
  await person().click(view.getByRole('button', { name: 'say' }));
  const leadOf = (words: string): Element | null =>
    view.getByText(words).closest('[data-toast]')?.querySelector(':scope > [aria-hidden] svg') ??
    null;
  expect(leadOf('Not sent')).not.toBeNull();
  expect(leadOf('Copied')).toBeNull();
});
