/**
 * What New item's window keeps (#2483, D-520): what was begun in it however it goes, the words of a press whose answer is not
 * there yet among them, and what was written while the answer was on its way. The answer comes to whichever window is open then,
 * and to what was kept where none is.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { whilePersonHere } from '../../lib/page-person';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { MadeItem } from './item-templates/made-words';
import type { ItemWords } from './item-templates/template-fill';
import type { TemplateFill } from './item-templates/use-template-fill';
import { draftSince, drafts, type Draft } from './new-item-draft';
import type { WindowMake } from './window-make';

/** What a press sent, and what its window stood with before anything was written. */
interface Pressed {
  readonly sent: ItemWords;
  readonly bare: ItemWords;
}

/** The windows open now, told what an earlier opening's press made. */
const openWindows = new Set<(made: MadeItem, pressed: Pressed) => void>();

export interface PressedItem {
  /** It is there: whether the window it was pressed in still is. `next` where that one goes on to another item. */
  readonly made: (made: MadeItem, next: boolean) => boolean;
  readonly refused: () => void;
}

export interface KeptNewItem {
  /** Whether the window opened with words begun before. */
  readonly back: boolean;
  /** Lets the words go; the choices stay. */
  readonly clear: () => void;
  /** `title` was taken out of its field and sent, with everything else as it stands. */
  readonly press: (title: string) => PressedItem;
}

export const useKeptNewItem = ({
  begunBack,
  now,
  filling,
  making,
}: {
  /** Whether it opened on a draft. */
  readonly begunBack: boolean;
  readonly now: Omit<Draft, 'making'>;
  readonly filling: TemplateFill;
  readonly making: WindowMake;
}): KeptNewItem => {
  const { user } = useSession();
  const { workspace } = useWorkspace();
  // Whose window it is, from its opening: it may close because they left.
  const [opensFor] = useState(whilePersonHere);
  const [back, setBack] = useState(begunBack);
  const here = useRef(true);
  const onItsWay = useRef<Pressed | null>(null);
  // Made, and the window only waits for Created to be read; `kept` where what is left of it was kept already.
  const ended = useRef<Pressed | 'kept' | null>(null);

  const store = (left: Draft | null): void => {
    if (left === null) drafts.drop(user.id, workspace.id);
    else drafts.keep(user.id, workspace.id, left);
  };
  /** What stands in the window; the title of a press is out of its field, and is there still unless another was typed. */
  const held = (title = ''): Draft => ({
    ...now,
    title: now.title === '' ? title : now.title,
    making: making.unanswered(),
  });
  const left = (): Draft | null => {
    const draft = held(onItsWay.current?.sent.title);
    return filling.written || draft.making !== null ? draft : null;
  };
  const leaves = useEffectEvent((): void => {
    // They have left and their drafts are forgotten: closing puts nothing back.
    if (!opensFor()) return;
    const pressed = ended.current;
    if (pressed === 'kept') return;
    store(pressed === null ? left() : draftSince(held(), pressed.sent, pressed.bare));
  });
  const told = useEffectEvent((made: MadeItem, { sent }: Pressed): void => {
    // Pressed again here meanwhile: that press has an answer of its own, for the same item.
    if (making.unanswered()?.id !== made.id || onItsWay.current !== null) return;
    making.over();
    if (made.earlier) return;
    if (draftSince(held(), sent, filling.bare) === null) setBack(false);
    filling.next(sent);
  });
  // However it goes: closed, or left for another page by a press on a message's toast or by Back (#2474).
  useEffect(() => {
    here.current = true;
    const tell = (made: MadeItem, pressed: Pressed): void => {
      told(made, pressed);
    };
    openWindows.add(tell);
    return (): void => {
      here.current = false;
      openWindows.delete(tell);
      leaves();
    };
  }, []);

  /** Made though its window has gone: only what was written since stays, in what was kept and in a window opened again. */
  const madeAfter = (made: MadeItem, pressed: Pressed): void => {
    if (!opensFor()) return;
    const kept = drafts.read(user.id, workspace.id);
    if (kept?.making?.id === made.id)
      store(
        made.earlier ? { ...kept, making: null } : draftSince(kept, pressed.sent, pressed.bare),
      );
    for (const tell of openWindows) tell(made, pressed);
  };

  /** What the window holds as its item is there, seen from the answer and not from the press. */
  const endHere = useEffectEvent((made: MadeItem, pressed: Pressed, next: boolean): void => {
    setBack(false);
    if (made.earlier) {
      // What was changed since that press is not in the item: all of it stays New item's draft.
      if (opensFor()) store({ ...held(pressed.sent.title), making: null });
      ended.current = 'kept';
      return;
    }
    drafts.drop(user.id, workspace.id);
    if (next) filling.next(pressed.sent);
    else ended.current = pressed;
  });

  return {
    back,
    clear: (): void => {
      making.over();
      drafts.drop(user.id, workspace.id);
      setBack(false);
      filling.next({ title: now.title, body: now.body });
    },
    press: (title): PressedItem => {
      const pressed: Pressed = { sent: { title, body: now.body }, bare: filling.bare };
      onItsWay.current = pressed;
      ended.current = null;
      return {
        made: (made, next): boolean => {
          onItsWay.current = null;
          if (here.current) endHere(made, pressed, next);
          else madeAfter(made, pressed);
          return here.current;
        },
        refused: (): void => {
          onItsWay.current = null;
        },
      };
    },
  };
};
