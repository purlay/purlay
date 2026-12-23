/**
 * "Skip to the conversation" — the first thing Tab finds.
 *
 * Without it a keyboard user crosses the whole sidebar on every page load before
 * reaching the thing they came for. It is moved wholly out of the viewport (stopped at the edge, its
 * bottom border showed over a dialog's scrim) rather than
 * hidden (`display: none` would take it out of the tab order too) and slides into
 * view on focus, over everything (`z-toast`), with the same ring as any control.
 *
 * It opens over whatever stands in the window's corner, the workspace's blue tile among them, so it lies on a plate of its
 * own: the ring is drawn on the plate, never against what is under it.
 */
const plateClasses =
  'absolute -top-full left-3 z-toast rounded-lg border-hairline border-border-strong bg-surface-100 p-1 focus-within:top-1';
const linkClasses = 'block rounded-md px-3 py-1 text-label text-ink';

interface SkipLinkProps {
  /** The `id` of the element that holds the page's main content. */
  readonly target: string;
  readonly children: React.ReactNode;
}

export const SkipLink = ({ target, children }: SkipLinkProps): React.JSX.Element => (
  <div className={plateClasses}>
    <a href={`#${target}`} className={linkClasses}>
      {children}
    </a>
  </div>
);
