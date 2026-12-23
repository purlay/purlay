/**
 * The cues that the columns go on past an edge (D-433): the columns fade into the table's surface at the right edge while any
 * column lies past it (macOS hides the scrollbar; a shadow cast on the dark page said nothing there), and a soft shadow
 * is cast from the pinned Item's edge while columns have gone under it. Each fades in and out with the scroll. Forced colours drop
 * both; Windows, the one system with them, then draws its scrollbar, which says it.
 */

/**
 * A strip inside the frame's right edge, from clear to the table's surface, over the columns that are cut there. It stops short of
 * the scrollbars where they take room (`--list-bar-x`, `--list-bar-y`, measured with the frame), so it never covers one.
 */
const EDGE_CUE_MORE =
  'pointer-events-none absolute top-0 z-raised w-8 opacity-0 edge-fade-end transition-opacity duration-hover ease-standard [[data-more-x]~&]:opacity-100';
const EDGE_CUE_MORE_STYLE: React.CSSProperties = {
  right: 'var(--list-bar-x, 0px)',
  bottom: 'var(--list-bar-y, 0px)',
};
/** A box from the pinned Item's edge on, which clips a strip just before it to the shadow it casts in. */
const EDGE_CUE_UNDER =
  'pointer-events-none absolute inset-y-0 z-raised w-8 overflow-clip opacity-0 transition-opacity duration-hover ease-standard [[data-scrolled-x]~&]:opacity-100';
const EDGE_CUE_UNDER_LINE = 'absolute inset-y-0 right-full w-6 shadow-float';

/** Drawn beside the List's window, whose scroll they read (`data-more-x`, `data-scrolled-x`). */
export const EdgeCues = ({
  pinnedWidth,
}: {
  /** The pinned Item's right edge; none where nothing is pinned. */
  readonly pinnedWidth: number | null;
}): React.JSX.Element => (
  <>
    <span aria-hidden data-edge-cue="more" className={EDGE_CUE_MORE} style={EDGE_CUE_MORE_STYLE} />
    {pinnedWidth === null ? null : (
      <span
        aria-hidden
        data-edge-cue="under"
        className={EDGE_CUE_UNDER}
        style={{ left: pinnedWidth }}
      >
        <span className={EDGE_CUE_UNDER_LINE} />
      </span>
    )}
  </>
);
