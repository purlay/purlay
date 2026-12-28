/**
 * The name field's typing: what was typed, put into the name's form at each key (`editDraft`), with the caret kept where the
 * person is typing, and with what each letter was typed as, which the field itself no longer shows (`DI` stands there as `di`
 * until Ş makes it `dış`).
 *
 * A letter still being composed (¨ waiting for its o, on a keyboard without ö) is left as the input method has it:
 * writing the field then would end the composition, and the mark alone is no letter of a name. It is
 * put into the form when the composition ends.
 *
 * `onInput` and not `onChange`: React says nothing of a letter typed over the same letter, and an i typed by hand over one
 * that came from a capital is no longer the capital's to change.
 */
import { useRef } from 'react';
import { draftOf, editDraft, type NameDraft } from './channel-name';

/** How many characters the event put before the caret, when it says so and they are there. */
const insertedBy = (event: Event, value: string, caret: number): number | undefined => {
  if (!(event instanceof InputEvent) || event.data === null) return undefined;
  if (event.inputType !== 'insertText' && event.inputType !== 'insertFromPaste') return undefined;
  return value.slice(0, caret).endsWith(event.data) ? event.data.length : undefined;
};

const isHistory = (event: Event): boolean =>
  event instanceof InputEvent && event.inputType.startsWith('history');

type Typing = Required<
  Pick<
    React.ComponentPropsWithoutRef<'input'>,
    'onInput' | 'onCompositionStart' | 'onCompositionEnd'
  >
>;

/** What a channel's name field does with what is typed, pasted, undone or composed in it. `name` is what it shows. */
export const useChannelNameTyping = (name: string, set: (name: string) => void): Typing => {
  const held = useRef<NameDraft>(draftOf(''));
  // What each name shown was typed as, for undo, which puts a name back and not how it was typed.
  const seen = useRef(new Map<string, NameDraft>());

  /** The draft the field shows, or the name itself when it was put there by something else than typing. */
  const current = (): NameDraft => {
    if (held.current.name !== name) {
      held.current = draftOf(name);
      seen.current.clear();
    }
    seen.current.set(held.current.name, held.current);
    return held.current;
  };

  const take = (input: HTMLInputElement, before: NameDraft, event: Event): void => {
    const { value } = input;
    const caret = input.selectionEnd ?? value.length;
    const inserted = insertedBy(event, value, caret);
    const undone = isHistory(event) ? seen.current.get(value) : undefined;
    const next =
      undone === undefined
        ? editDraft(before, { value, caret, ...(inserted === undefined ? {} : { inserted }) })
        : { draft: undone, caret };
    held.current = next.draft;
    seen.current.set(next.draft.name, next.draft);
    // Only when it differs: a field that is written to forgets what undo would put back.
    if (value !== next.draft.name) {
      input.value = next.draft.name;
      input.setSelectionRange(next.caret, next.caret);
    }
    set(next.draft.name);
  };

  return {
    onInput: (event): void => {
      const input = event.currentTarget;
      if (event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing)
        set(input.value);
      else take(input, current(), event.nativeEvent);
    },
    onCompositionStart: (): void => {
      current();
    },
    // From the draft the composition began on: the name shown since is the input method's.
    onCompositionEnd: (event): void => {
      take(event.currentTarget, held.current, event.nativeEvent);
    },
  };
};
