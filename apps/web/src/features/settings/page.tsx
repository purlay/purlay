/**
 * The shape every settings page shares (D-146): a title and one sentence, then cards; inside a card,
 * rows with a label and a sentence on the left and the control on the right.
 *
 * One shape so the pages read alike and so a page cannot drift into a layout of its own: the column
 * width, the ground under the cards, the gap between them and the rows' padding are decided here and
 * nowhere else. The column is the main area's full width, from its left edge (D-177), on `surface-000`; a card is `surface-100`
 * with a hairline and the card shadow, so in both themes the card is a step above its ground.
 *
 * Below the narrow breakpoint a row stacks — label, then a full-width control — because a label and a
 * 360px field do not fit beside each other in 390px.
 */
import { useId } from 'react';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { NavToggle } from '../shell/nav';
import { ReturnedNotice } from '../shell/returned-notice';

interface SettingsPageProps {
  readonly title: string;
  readonly description: string;
  /** Beside the title: a page's one primary action (Invite people on Members). */
  readonly action?: React.ReactNode;
  readonly children: React.ReactNode;
}

export const SettingsPage = ({
  title,
  description,
  action,
  children,
}: SettingsPageProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {/* Narrow, the settings' navigation is in the overlay: this bar is the way to it. */}
      <header className="hidden h-header shrink-0 items-center gap-3 border-b-hairline border-border-subtle bg-surface-100 pr-4 pl-5 max-narrow:flex">
        <NavToggle />
        <span className="text-heading text-ink">{t('settings.title')}</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-surface-000">
        <div className="flex w-full flex-col gap-8 px-8 pt-10 pb-16 max-narrow:px-4 max-narrow:pt-6 max-narrow:pb-10">
          <header className="flex items-start justify-between gap-6 max-narrow:flex-col max-narrow:gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-page-title max-phone:text-page-title-narrow text-ink">{title}</h1>
              <p className="text-body text-ink-muted">{description}</p>
            </div>
            {action !== undefined && <div className="shrink-0">{action}</div>}
          </header>
          <ReturnedNotice />
          {children}
        </div>
      </div>
    </>
  );
};

interface SettingsCardProps {
  readonly title?: string;
  readonly description?: string;
  /** Right of the card's heading: a filter, a count, a secondary action. */
  readonly actions?: React.ReactNode;
  /** Under the rows, right-aligned: Save, and what became of the last save, to its left. */
  readonly footer?: React.ReactNode;
  /** The danger zone: the edge in the danger tone, so what is irreversible looks it. */
  readonly tone?: 'default' | 'danger';
  readonly children: React.ReactNode;
}

export const SettingsCard = ({
  title,
  description,
  actions,
  footer,
  tone = 'default',
  children,
}: SettingsCardProps): React.JSX.Element => {
  const headingId = useId();
  return (
    <section
      {...(title === undefined ? {} : { 'aria-labelledby': headingId })}
      className={cn(
        'overflow-hidden rounded-xl border-hairline bg-surface-100 shadow-card',
        tone === 'danger' ? 'border-danger' : 'border-border-subtle',
      )}
    >
      {title !== undefined && (
        <header className="relative flex items-start justify-between gap-4 px-6 py-4 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-hair after:bg-border-subtle max-narrow:flex-col max-narrow:gap-3 max-narrow:px-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2
              id={headingId}
              className={cn('text-heading', tone === 'danger' ? 'text-danger-text' : 'text-ink')}
            >
              {title}
            </h2>
            {description !== undefined && (
              <p className="text-label font-normal text-ink-muted">{description}</p>
            )}
          </div>
          {actions !== undefined && (
            // On a narrow window the actions go under the heading, where they have its width.
            <div className="flex shrink-0 flex-wrap items-center gap-2 max-narrow:w-full">
              {actions}
            </div>
          )}
        </header>
      )}
      <div className="flex flex-col">{children}</div>
      {footer !== undefined && (
        <footer className="flex items-center justify-end gap-3 border-t-hairline border-border-subtle bg-surface-050 px-6 py-3 max-narrow:px-4">
          {footer}
        </footer>
      )}
    </section>
  );
};

interface SettingsRowProps {
  readonly label: string;
  /** Beside the label: a short state of the row, such as a count. */
  readonly tag?: React.ReactNode;
  readonly description?: React.ReactNode;
  /** The control's id, when the label names a single field; otherwise the label is plain text. */
  readonly htmlFor?: string;
  /** The description's id, for the control to name it as its `aria-describedby` where the label alone does not say enough. */
  readonly descriptionId?: string;
  /** A control wider than a field (a set of choices): it takes the row's width under the label. */
  readonly wide?: boolean;
  /** A field or a select: the control column is a field's width, so fields line up row to row. */
  readonly fill?: boolean;
  /**
   * A single check box: it stays beside its label at every width, as a phone's settings list draws a
   * switch, rather than dropping under the words on a line of its own.
   */
  readonly toggle?: boolean;
  readonly children: React.ReactNode;
}

/** A row's label, with its tag beside it where it has one. */
const TaggedLabel = ({
  tag,
  children,
}: {
  readonly tag: React.ReactNode;
  readonly children: React.ReactNode;
}): React.ReactNode =>
  tag === undefined ? (
    children
  ) : (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {tag}
    </div>
  );

export const SettingsRow = ({
  label,
  tag,
  description,
  htmlFor,
  descriptionId,
  wide = false,
  fill = false,
  toggle = false,
  children,
}: SettingsRowProps): React.JSX.Element => (
  <div
    className={cn(
      'flex not-first:border-t-hairline border-border-subtle px-6 py-5 max-narrow:px-4 max-narrow:py-4',
      !toggle && 'max-narrow:flex-col max-narrow:gap-3',
      toggle
        ? cn('justify-between gap-6', description === undefined ? 'items-center' : 'items-start')
        : wide
          ? 'flex-col gap-3'
          : // A label alone is centred on the control beside it; with a description it hangs from the top.
            cn(
              'justify-between gap-6',
              description === undefined ? 'items-center max-narrow:items-start' : 'items-start',
            ),
    )}
  >
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <TaggedLabel tag={tag}>
        {htmlFor === undefined ? (
          <span className="text-label text-ink">{label}</span>
        ) : (
          <label htmlFor={htmlFor} className="text-label text-ink">
            {label}
          </label>
        )}
      </TaggedLabel>
      {description !== undefined && (
        <p id={descriptionId} className="text-label font-normal text-ink-muted">
          {description}
        </p>
      )}
    </div>
    <div
      className={cn(
        'flex min-w-0 items-center gap-2',
        !toggle && 'max-narrow:w-full',
        toggle
          ? 'shrink-0 justify-end'
          : wide
            ? 'w-full'
            : fill
              ? 'w-full max-w-field shrink-0 max-narrow:max-w-none'
              : 'max-w-field shrink-0 justify-end max-narrow:max-w-none max-narrow:justify-start',
      )}
    >
      {children}
    </div>
  </div>
);

/** The words beside a card's Save: what became of the last save, quiet when it went well. */
export const SaveOutcome = ({
  outcome,
}: {
  readonly outcome: { readonly ok: boolean; readonly words: string } | null;
}): React.JSX.Element | null =>
  outcome === null ? null : (
    <p
      role={outcome.ok ? 'status' : 'alert'}
      className={cn(
        'mr-auto text-label font-normal',
        outcome.ok ? 'text-ink-muted' : 'text-danger-text',
      )}
    >
      {outcome.words}
    </p>
  );

interface SettingsTextRowProps extends Omit<
  React.ComponentPropsWithRef<'input'>,
  'id' | 'aria-invalid' | 'aria-describedby'
> {
  readonly label: string;
  readonly hint?: string;
  /** Present only when the value is wrong; its presence is what marks the field invalid. */
  readonly error?: string;
  /** Under the field, beside it: a one-press fill such as "Use this device's time zone". */
  readonly after?: React.ReactNode;
}

/**
 * A text field as a settings row: the label and hint on the left, the field on the right. The same
 * wiring as `TextField` (`ui/text-field.tsx`) — a real label, the hint and the error in
 * `aria-describedby`, the error announced and drawn with an icon, never by colour alone.
 */
export const SettingsTextRow = ({
  label,
  hint,
  error,
  after,
  className,
  ...rest
}: SettingsTextRowProps): React.JSX.Element => {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error === undefined ? null : errorId]
    .filter((value) => value !== null)
    .join(' ');
  return (
    <div className="flex items-start justify-between gap-6 not-first:border-t-hairline border-border-subtle px-6 py-5 max-narrow:flex-col max-narrow:gap-3 max-narrow:px-4 max-narrow:py-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={id} className="text-label text-ink">
          {label}
        </label>
        {hint !== undefined && (
          <p id={hintId} className="text-label font-normal text-ink-muted">
            {hint}
          </p>
        )}
      </div>
      <div className="flex w-full max-w-field shrink-0 flex-col items-start gap-2 max-narrow:max-w-none">
        <input
          {...rest}
          id={id}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy === '' ? undefined : describedBy}
          className={cn(
            'h-control w-full rounded-md border-hairline bg-surface-100 px-3 text-body text-ink placeholder:text-ink-placeholder max-narrow:h-touch max-narrow:text-title max-narrow:font-normal',
            error === undefined ? 'border-field-edge border-b-field-edge-bottom' : 'border-danger',
            className,
          )}
        />
        {error !== undefined && (
          <p
            id={errorId}
            role="alert"
            className="flex items-center gap-1 text-caption text-danger-text"
          >
            <Icon name="failed" size="sm" />
            {error}
          </p>
        )}
        {after}
      </div>
    </div>
  );
};

/**
 * What goes inside a card's body, said once: a block that loads, fails or has nothing to show, a row of controls, a
 * stack of fields. The same four strings were pasted into some sixty places, and each paste could drift from the
 * card's own padding.
 */
export const cardBodyClasses = 'flex flex-col gap-3 px-6 py-5 max-narrow:px-4';
export const cardNoteClasses = 'px-6 py-5 text-body text-ink-muted max-narrow:px-4';
export const cardRowClasses = 'flex items-center gap-3 px-6 py-5 max-narrow:px-4';
export const cardPlainClasses = 'px-6 py-5 max-narrow:px-4';
/** The notice of a form's begun words, under the card's first field. */
export const cardNoticeClasses = 'mx-6 mb-5 max-narrow:mx-4';
