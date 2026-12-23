/**
 * One way in or out of a channel on its Integrations tab — GitHub, incoming and outgoing webhooks: a card with what it is and
 * what it brings, then what is set up and how to set up another. None of the three is the tab's one thing, so what makes one is
 * an ordinary button in each.
 */
import { useId } from 'react';
import { Icon, type GlyphName } from '../../../components/icon';

export const IntegrationCard = ({
  glyph,
  title,
  body,
  children,
}: {
  readonly glyph: GlyphName;
  readonly title: string;
  readonly body: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-4 rounded-row border-hairline border-border-subtle bg-surface-100 p-4 max-narrow:p-3"
    >
      <header className="flex items-start gap-3">
        <span className="flex size-control shrink-0 items-center justify-center rounded-md bg-surface-200 text-ink-muted">
          <Icon name={glyph} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={titleId} className="text-body font-semibold text-ink">
            {title}
          </h3>
          <p className="text-label text-ink-muted">{body}</p>
        </div>
      </header>
      {children}
    </section>
  );
};
