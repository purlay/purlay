/**
 * A message's acts as data, for a place that is not a menu: ⌘K, which offers them for the message in focus (D-536, as D-420 does
 * for an item). The same items the More menu draws (`message-acts.tsx`), a module's among them, are drawn by the row into a hidden
 * box that writes down what each says and does; so the palette's list cannot differ from the menu's.
 *
 * It is drawn in the row, because what an act needs is there (its channel's pins, its editor, its dialogs), and only while the
 * palette asks for that row: no other row does anything for it.
 */
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { GlyphName } from '../../../components/icon';
import type { Selected } from '../../../lib/selection';
import type { MenuItemProps, MenuSubProps } from '../../../ui/menu';
import { MenuSurface, type MenuSurfaceParts } from '../../../ui/menu-surface';

export interface ListedAct {
  readonly id: string;
  readonly label: string;
  readonly glyph: GlyphName;
  readonly shortcut: string | undefined;
  readonly danger: boolean;
  readonly current: boolean;
  readonly run: () => void;
  /** The choices it goes on to, a submenu's items; none for one that is done at once. */
  readonly choices: readonly ListedAct[];
}

interface Asked {
  /** The row whose acts are asked for (`data-row-key`). */
  readonly rowKey: string;
  /** What was selected as they were asked for, for a quote. */
  readonly selected: Selected | null;
}

interface Listed {
  readonly asked: Asked | null;
  readonly subject: string;
  readonly acts: readonly ListedAct[];
}

const NOTHING: Listed = { asked: null, subject: '', acts: [] };
const listed = createStore<Listed>(() => NOTHING);

/** Asks one row for its acts, or none. */
export const askForActs = (asked: Asked | null): void => {
  listed.setState({ ...NOTHING, asked }, true);
};

/** What the row asked for has written down; empty until it has. */
export const useListedActs = (): Listed => useStore(listed);

/** What was asked of this row, or null while its acts are not the ones wanted. */
export const useActsWanted = (rowKey: string): Asked | null =>
  useStore(listed, ({ asked }) => (asked?.rowKey === rowKey ? asked : null));

type Entry =
  | { readonly kind: 'item'; readonly props: MenuItemProps }
  | { readonly kind: 'sub'; readonly props: MenuSubProps };

interface Book {
  readonly write: (id: string, entry: Entry) => void;
  readonly strike: (id: string) => void;
}

const BookContext = createContext<Book | null>(null);

const ACT = 'data-listed-act';

const useEntry = (entry: Entry): string => {
  const id = useId();
  const book = useContext(BookContext);
  useLayoutEffect(() => {
    book?.write(id, entry);
  });
  useLayoutEffect(
    () => (): void => {
      book?.strike(id);
    },
    [book, id],
  );
  return id;
};

const Item = (props: MenuItemProps): React.JSX.Element => {
  const id = useEntry({ kind: 'item', props });
  return <span {...{ [ACT]: id }}>{props.children}</span>;
};

const Sub = (props: MenuSubProps): React.JSX.Element => {
  const id = useEntry({ kind: 'sub', props });
  return <span {...{ [ACT]: id }}>{props.children}</span>;
};

const PARTS: MenuSurfaceParts = { Item, Sub, Separator: () => <></> };

/** The acts drawn directly in `box`, in the order they are drawn; one that cannot be chosen now is not offered. */
const readActs = (box: Element, book: ReadonlyMap<string, Entry>): readonly ListedAct[] => {
  const within = box.closest(`[${ACT}]`);
  return Array.from(box.querySelectorAll(`[${ACT}]`))
    .filter((mark) => (mark.parentElement?.closest(`[${ACT}]`) ?? null) === within)
    .flatMap((mark): readonly ListedAct[] => {
      const id = mark.getAttribute(ACT) ?? '';
      const entry = book.get(id);
      if (
        entry === undefined ||
        (entry.kind === 'item' &&
          (entry.props.disabled === true || entry.props.reason !== undefined))
      )
        return [];
      const about = { id, glyph: entry.props.glyph ?? 'more' } as const;
      if (entry.kind === 'sub') {
        const choices = readActs(mark, book);
        const { label } = entry.props;
        const nothing = (): void => undefined;
        return [
          {
            ...about,
            label,
            shortcut: undefined,
            danger: false,
            current: false,
            run: nothing,
            choices,
          },
        ];
      }
      const { shortcut, tone, current = false, onSelect } = entry.props;
      return [
        {
          ...about,
          label: mark.textContent,
          shortcut,
          danger: tone === 'danger',
          current,
          run: onSelect,
          choices: [],
        },
      ];
    });
};

/** The row's side: draws the items out of sight and writes them down, again whenever one of them changes. */
export const ListedActs = ({
  rowKey,
  subject,
  children,
}: {
  readonly rowKey: string;
  readonly subject: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const box = useRef<HTMLDivElement>(null);
  const entries = useRef(new Map<string, Entry>());
  const [version, setVersion] = useState(0);
  const book = useMemo((): Book => {
    const changed = (): void => {
      setVersion((was) => was + 1);
    };
    return {
      write: (id, entry): void => {
        entries.current.set(id, entry);
        changed();
      },
      strike: (id): void => {
        entries.current.delete(id);
        changed();
      },
    };
  }, []);
  // The message went while the palette is open: what is no longer there is not offered. Another row's acts are not touched.
  useLayoutEffect(
    () => (): void => {
      listed.setState((was) =>
        was.asked?.rowKey === rowKey ? { ...NOTHING, asked: was.asked } : was,
      );
    },
    [rowKey],
  );
  useLayoutEffect(() => {
    if (box.current === null) return;
    const acts = readActs(box.current, entries.current);
    listed.setState((was) => (was.asked === null ? was : { ...was, subject, acts }));
  }, [version, subject]);
  return (
    <div ref={box} hidden>
      <BookContext.Provider value={book}>
        <MenuSurface.Provider value={PARTS}>{children}</MenuSurface.Provider>
      </BookContext.Provider>
    </div>
  );
};
