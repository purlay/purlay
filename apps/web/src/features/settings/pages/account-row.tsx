/**
 * A row of the account's page (D-562): a way in, the second step, a place the account is signed in. A mark, what it is, the
 * small print under it, and what can be done with it at the end, or under the words on a narrow window. Rows stand in a `ul`.
 */
import { Icon, type GlyphName } from '../../../components/icon';
import { cn } from '../../../ui/cn';

const pillTones = {
  quiet: 'bg-surface-200 text-ink-muted',
  success: 'bg-success-subtle text-success-text',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
} as const;

/** A short state beside a row's name. */
export const AccountPill = ({
  tone = 'quiet',
  children,
}: {
  readonly tone?: keyof typeof pillTones;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-badge shrink-0 items-center rounded-pill px-2 text-caption',
      pillTones[tone],
    )}
  >
    {children}
  </span>
);

/** A sentence in a row that asks to be read: a mark and the words. */
export const AccountNote = ({
  tone = 'quiet',
  children,
}: {
  readonly tone?: 'quiet' | 'warning';
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'mt-1 flex items-start gap-2 text-label font-normal',
      tone === 'warning' ? 'text-warning-text' : 'text-ink-muted',
    )}
  >
    <span className="mt-0-5 inline-flex shrink-0">
      <Icon name={tone === 'warning' ? 'warning' : 'info'} size="sm" />
    </span>
    <span className="min-w-0 text-pretty wrap-anywhere">{children}</span>
  </span>
);

interface AccountRowProps {
  readonly glyph: GlyphName;
  readonly title: string;
  readonly pill?: React.ReactNode;
  /** Which one it is: an address, a name at the provider. Whole, never cut. */
  readonly value?: string | undefined;
  /** What is known of it, in sentences; nothing is drawn for what is not known. */
  readonly small?: string | undefined;
  readonly note?: React.ReactNode;
  /** What stands under all of it, as wide as the words and the button: a list that is the row's own. */
  readonly below?: React.ReactNode;
  /** The id of all the words, for a button whose name alone does not say which row it is of. */
  readonly wordsId?: string;
  readonly children?: React.ReactNode;
}

export const AccountRow = ({
  glyph,
  title,
  pill,
  value,
  small,
  note,
  below,
  wordsId,
  children,
}: AccountRowProps): React.JSX.Element => {
  const head = (
    <div className="flex min-w-0 flex-1 items-start justify-between gap-x-6 gap-y-3 max-narrow:flex-col">
      <div id={wordsId} className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-label text-ink">
          <span className="min-w-0 wrap-anywhere">{title}</span>
          {pill}
        </span>
        {value !== undefined && <span className="text-body text-ink wrap-anywhere">{value}</span>}
        {small !== undefined && small !== '' && (
          <span className="text-caption text-ink-muted">{small}</span>
        )}
        {note}
      </div>
      {children !== undefined && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
  return (
    <li className="flex items-start gap-4 not-first:border-t-hairline border-border-subtle px-6 py-4 max-narrow:px-4">
      <span
        aria-hidden="true"
        className="inline-flex size-control shrink-0 items-center justify-center rounded-md bg-surface-200 text-ink-muted"
      >
        <Icon name={glyph} />
      </span>
      {below === undefined ? (
        head
      ) : (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {head}
          {below}
        </div>
      )}
    </li>
  );
};
