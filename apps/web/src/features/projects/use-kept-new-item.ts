/**
 * New item's window and what is kept of it (#2483, D-520): the words and what became of the ones sent, in the window while one is
 * open and in the draft while none is. An answer changes them by the rules of `new-item-making.ts`, wherever they are by then.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { newId } from '../../data/server-time';
import { whilePersonHere } from '../../lib/page-person';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { MadeItem } from './item-templates/made-words';
import type { TemplateFill } from './item-templates/use-template-fill';
import { drafts, type Draft } from './new-item-draft';
import {
  cleared,
  closed,
  made,
  pressed,
  refused,
  renamed,
  waitsBehind,
  written,
  type SentItem,
} from './new-item-making';

type Change = (held: Draft) => Draft;
type Answered = Omit<MadeItem, 'earlier'>;

/** The windows open now, for an answer to a press in one that has gone. */
const openWindows = new Set<(change: Change) => void>();

/** A press not answered: the id its item goes by, and the item where another press of it was answered. */
interface OnItsWay {
  id: string;
  known: Answered | null;
}
const onTheirWay = new Set<OnItsWay>();

export interface PressedItem {
  readonly id: string;
  /** What each press of this item said, this one last. */
  readonly sent: readonly SentItem[];
  /** `taken` is taken for good: the id it goes by from here, the same for each press of it. */
  readonly renamed: (taken: string) => string;
  /** What another press of the same item made meanwhile. */
  readonly known: () => Answered | null;
  /** It is there: whether the window it was pressed in still is. `next` where that one goes on to another item. */
  readonly made: (made: MadeItem, next: boolean) => boolean;
  /** Its title where it waits behind one typed since; `null` where its words are in sight. */
  readonly refused: () => string | null;
}

export interface KeptNewItem {
  /** Whether the window opened with words begun before. */
  readonly back: boolean;
  /** Lets the words go; the choices stay. */
  readonly clear: () => void;
  /** The title was taken out of its field and is sent, with everything else as it stands. */
  readonly press: (sent: SentItem, templateId: string | null) => PressedItem;
}

export const useKeptNewItem = ({
  begun,
  begunBack,
  now,
  filling,
}: {
  readonly begun: Draft;
  /** Whether it opened on a draft. */
  readonly begunBack: boolean;
  readonly now: Omit<Draft, 'course' | 'behind'>;
  readonly filling: TemplateFill;
}): KeptNewItem => {
  const { user } = useSession();
  const { workspace } = useWorkspace();
  // Whose window it is, from its opening: it may close because they left.
  const [opensFor] = useState(whilePersonHere);
  const [back, setBack] = useState(begunBack);
  const here = useRef(true);
  const standing = useRef<Pick<Draft, 'course' | 'behind'>>(begun);
  // Made, and the window goes now or once Created was read: it is emptied as it goes, not under the person's eyes.
  const atClose = useRef<Change | null>(null);

  const store = (left: Draft | null): void => {
    if (left === null) drafts.drop(user.id, workspace.id);
    else drafts.keep(user.id, workspace.id, left);
  };
  const held = (): Draft => ({
    ...now,
    course: standing.current.course,
    behind: standing.current.behind,
  });
  const changeHere = useEffectEvent((change: Change): void => {
    const before = held();
    const after = change(before);
    if (after === before) return;
    standing.current = after;
    if (after.title !== before.title || after.body !== before.body) filling.write(after);
    if (!written(after)) setBack(false);
  });
  /** In the window open now, whichever it is, or in the draft. */
  const change = (by: Change): void => {
    for (const tell of openWindows) tell(by);
    const kept = drafts.read(user.id, workspace.id);
    if (kept === undefined) return;
    const after = by(kept);
    if (after !== kept) store(closed(after));
  };
  const leaves = useEffectEvent((): void => {
    // They have left and their drafts are forgotten: closing puts nothing back.
    if (!opensFor()) return;
    store(closed(atClose.current?.(held()) ?? held()));
  });
  // What was kept is the window's while it is open. However it goes: closed, or left for another page by a press on a message's
  // toast or by Back (#2474).
  useEffect(() => {
    here.current = true;
    drafts.drop(user.id, workspace.id);
    const tell = (by: Change): void => {
      changeHere(by);
    };
    openWindows.add(tell);
    return (): void => {
      here.current = false;
      openWindows.delete(tell);
      leaves();
    };
  }, [user.id, workspace.id]);

  return {
    back,
    clear: (): void => {
      changeHere(cleared);
      setBack(false);
    },
    press: (sent, templateId): PressedItem => {
      const { held: after, making } = pressed(held(), sent, templateId, newId());
      standing.current = after;
      atClose.current = null;
      const way: OnItsWay = { id: making.id, known: null };
      onTheirWay.add(way);
      return {
        id: making.id,
        sent: making.sent,
        known: () => way.known,
        renamed: (taken): string => {
          if (way.id !== taken) return way.id;
          const free = newId();
          change((each) => renamed(each, taken, free));
          for (const each of onTheirWay) if (each.id === taken) each.id = free;
          return free;
        },
        made: (madeItem, next): boolean => {
          onTheirWay.delete(way);
          for (const other of onTheirWay) if (other.id === way.id) other.known = madeItem;
          const free = newId();
          const isMade: Change = (each) => made(each, way.id, madeItem.item, free);
          if (here.current && (!next || madeItem.earlier)) atClose.current = isMade;
          else change(isMade);
          if (here.current) setBack(false);
          return here.current;
        },
        refused: (): string | null => {
          onTheirWay.delete(way);
          const left: Draft[] = [];
          change((each) => {
            const after = refused(each, way.id);
            left.push(after);
            return after;
          });
          return left.some((each) => waitsBehind(each, way.id)) ? sent.title : null;
        },
      };
    },
  };
};
