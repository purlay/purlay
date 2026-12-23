/**
 * A channel's column with no messages to show: an empty feed, or a channel that is not there any more. Both are the shared
 * empty state in the middle of the room there is.
 */
import type { PlainKey } from '../../../i18n/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { GlyphEmptyState } from '../../../ui/states';

/** In the middle by its margins, not by the box: in a window too low for it, its top can still be scrolled to. */
const Middle = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
    <div className="m-auto w-full">{children}</div>
  </div>
);

export const EmptyFeed = ({
  conversation,
  body,
}: {
  readonly conversation: boolean;
  readonly body: PlainKey;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Middle>
      <GlyphEmptyState
        framed={false}
        tone="accent"
        glyph={conversation ? 'person' : 'channel'}
        title={t('state.feed.empty.title')}
        body={t(body)}
      />
    </Middle>
  );
};

/** Archived, left on another screen, or taken out by somebody else while it was open (D-123, D-172); or never there. */
export const GoneChannel = ({
  why,
}: {
  readonly why: 'archived' | 'left' | 'removed' | 'missing';
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Middle>
      <GlyphEmptyState
        as="h1"
        framed={false}
        tone="accent"
        glyph={why === 'archived' ? 'archive' : 'channel'}
        title={t(`state.channel.${why}.title`)}
        body={t(`state.channel.${why}.body`)}
      />
    </Middle>
  );
};
