/**
 * What the palette offers from chat: the acts of the message in focus (D-536), first, under whose message it is, as an item's are
 * under its key (D-420). The list is the row's own (`messages/listed-acts.tsx`); this asks for it while the palette is open and
 * hands it up as the palette's rows.
 */
import { useContext, useEffect, useLayoutEffect, useMemo } from 'react';
import { SelectedAtOpening } from '../../lib/selection';
import type { PaletteSource } from '../../modules/manifest';
import type { PaletteItem } from '../palette/rank';
import { ROW } from './messages/active-row';
import { askForActs, useListedActs, type ListedAct } from './messages/listed-acts';

const rowOf = (act: ListedAct, subject: string): PaletteItem => ({
  id: `message:${act.id}`,
  group: 'actions',
  section: { id: 'message', label: subject },
  label: act.label,
  glyph: act.glyph,
  recency: '',
  runs: true,
  // Once the focus is back on the message: a question asked in a dialog, an editor, a composer start from there.
  after: 'return',
  run: act.run,
  ...(act.shortcut === undefined ? {} : { shortcut: act.shortcut }),
  ...(act.danger ? { danger: true } : {}),
  ...(act.current ? { checked: true } : {}),
  ...(act.choices.length === 0
    ? {}
    : {
        step: {
          title: act.label,
          subject,
          items: () => act.choices.map((choice) => rowOf(choice, subject)),
        },
      }),
});

const ChatPaletteSource = ({ onItems, from, query }: React.ComponentProps<PaletteSource>): null => {
  const selected = useContext(SelectedAtOpening);
  const rowKey = from?.closest<HTMLElement>(ROW)?.dataset['rowKey'] ?? null;
  const { subject, acts } = useListedActs();
  useLayoutEffect(() => {
    askForActs(rowKey === null ? null : { rowKey, selected });
    return (): void => {
      askForActs(null);
    };
  }, [rowKey, selected]);
  const items = useMemo(() => acts.map((act) => rowOf(act, subject)), [acts, subject]);
  useEffect(() => {
    onItems(items);
  }, [items, onItems, query]);
  return null;
};

export default ChatPaletteSource;
