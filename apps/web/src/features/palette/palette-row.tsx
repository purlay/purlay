/** One option of the command palette, as it is drawn: the palette decides which is current and what choosing it does. */
import { Icon } from '../../components/icon';
import { Avatar } from '../../ui/avatar';
import { cn } from '../../ui/cn';
import { GroupFace } from '../../ui/group-face';
import { highlighted } from '../../ui/highlighted';
import { Kbd } from '../../ui/kbd';
import { ariaKeyShortcuts } from '../../ui/keys';
import { VisuallyHidden } from '../../ui/visually-hidden';
import type { PaletteItem, Shown } from './rank';

/** A label with the matched letters in semibold. */
const Emphasised = ({
  text,
  positions,
}: {
  readonly text: string;
  readonly positions: readonly number[];
}): React.JSX.Element => {
  if (positions.length === 0) return <>{text}</>;
  const marked = new Set(positions);
  const runs: { readonly text: string; readonly strong: boolean }[] = [];
  // By UTF-16 position, as the matcher reports them; a run is rejoined, so a pair is never torn.
  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index);
    const strong = marked.has(index);
    const last = runs.at(-1);
    if (last?.strong === strong) runs[runs.length - 1] = { text: last.text + character, strong };
    else runs.push({ text: character, strong });
  }
  return (
    <>
      {runs.map((run, index) =>
        run.strong ? (
          <b key={index} className="font-semibold text-ink">
            {run.text}
          </b>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </>
  );
};

/** The ink of a row that is off or takes something away, its words' and its glyph's alike; none for any other. */
const toneOf = ({ off, danger, invalid }: PaletteItem): string | null => {
  // Why a typed value is none is an explanation to be read, not a closed row.
  if (invalid === true) return 'text-ink-muted';
  if (off !== undefined) return 'text-ink-faint';
  return danger === true ? 'text-pill-red-ink' : null;
};

/** What leads a row: the faces of a group, a person's avatar, or the glyph of what it is on a quiet square. */
const RowTile = ({
  item,
  active,
}: {
  readonly item: PaletteItem;
  readonly active: boolean;
}): React.JSX.Element => {
  if (item.faces !== undefined)
    return <GroupFace peers={item.faces} surface={active ? 'selected' : 'surface'} />;
  if (item.avatar !== undefined)
    return <Avatar size="sm" name={item.avatar.name} username={item.avatar.username} />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-avatar-sm shrink-0 items-center justify-center rounded-md bg-surface-200',
        toneOf(item) ?? 'text-ink-muted',
      )}
    >
      {item.tile ?? <Icon name={item.glyph} />}
    </span>
  );
};

/** One option: its tile, its words, and at its end its quiet second line, why it is off, its key or its check. */
export const PaletteRow = ({
  id,
  entry,
  active,
  onActivate,
  onPointerMove,
}: {
  readonly id: string;
  readonly entry: Shown;
  readonly active: boolean;
  readonly onActivate: () => void;
  readonly onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
}): React.JSX.Element => {
  const { item } = entry;
  const off = item.off;
  const reason = off?.reason ?? null;
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      {...highlighted(active)}
      aria-disabled={off === undefined ? undefined : true}
      aria-keyshortcuts={
        item.shortcut === undefined || off !== undefined
          ? undefined
          : ariaKeyShortcuts(item.shortcut)
      }
      // The choice in use (the stage the item is in) is said, not only drawn: its check is hidden from a screen reader.
      aria-checked={item.checked === true ? true : undefined}
      onClick={onActivate}
      onPointerMove={onPointerMove}
      // One height for every row, whatever its tile (glyph, avatar or faces): the list is a column.
      className={cn(
        'reached-forced flex h-10 max-narrow:h-touch items-center gap-3 rounded-row px-3 text-body',
        // An off row reads as the menu's disabled entry: its pointer says no, its glyph is as faint as its words.
        off === undefined ? 'cursor-pointer' : 'cursor-not-allowed',
        toneOf(item) ?? 'text-ink',
        active && 'bg-accent-subtle',
      )}
    >
      <RowTile item={item} active={active} />
      <span className="min-w-0 flex-1 truncate">
        <Emphasised text={item.label} positions={entry.positions} />
      </span>
      {reason !== null && off?.said === false ? (
        // Said once under the rows that share it, as a menu's note says it, but every one of them names it for a screen reader.
        <VisuallyHidden>{reason}</VisuallyHidden>
      ) : null}
      {reason !== null && off?.said === true ? (
        <span className="max-w-1/2 shrink-0 truncate text-caption text-ink-muted">{reason}</span>
      ) : item.hint === undefined ? null : (
        <span className="max-w-1/3 shrink-0 truncate text-caption text-ink-muted">{item.hint}</span>
      )}
      {item.shortcut === undefined || off !== undefined ? null : (
        <span aria-hidden="true" className="shrink-0">
          <Kbd>{item.shortcut}</Kbd>
        </span>
      )}
      {item.checked === true ? (
        <span aria-hidden="true" className="inline-flex shrink-0 text-accent-text">
          <Icon name="confirm" />
        </span>
      ) : null}
    </div>
  );
};
