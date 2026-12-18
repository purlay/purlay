/**
 * "Inbox" on the rail: where the person finds what they were told (D-106).
 *
 * It carries how many wait, as the approved design draws it (2026-11-30; the owner's call of 2026-12-01 over D-106's
 * dot): the channels' unread mentions added up — the same fact as their badges, said once where the inbox is, so it can be
 * seen with the sidebar closed — and the updates a module wrote (D-286) waiting unread, by the server's count. In Deep Work,
 * when the badges draw nothing (D-15), neither does it: the inbox itself still lists everything.
 *
 * It is the link to the inbox's page, on every width (D-208, amended): a panel of the newest ten beside the rail
 * was a second, smaller inbox on top of the page, and the page is where reading, categories and Mark all read
 * already are.
 */
import { useChannels, useUpdatesUnread } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link, useRoute } from '../../../router/router-provider';
import { Tooltip } from '../../../ui/tooltip';
import { useDeepWork } from '../../shell/deep-work';
import { RailItemContent, railItemClasses } from '../../shell/rail-item';
import { useWorkspace } from '../../shell/workspace';
import { noticesOf } from '../../../modules/registry';
import { useSession } from '../../session/session';

/** Past this the count says 99+. */
const INBOX_COUNT_MAX = 99;

export const InboxLink = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const { match, search } = useRoute();
  const channels = useChannels(workspace.id).data;
  // Its Mentions view is a place of its own on the rail: there, that place is the page.
  const current =
    match.name === 'inbox' && new URLSearchParams(search).get('category') !== 'mentions';
  const quiet = useDeepWork().until !== null;
  // What a module told the person counts with what the channels did, where a running module writes notices (D-286).
  const updates = useUpdatesUnread(
    workspace.id,
    Object.keys(noticesOf(useSession().modules)).length > 0,
  );
  // How many wait, as the approved design counts the inbox (owner, 2026-12-01): the mentions the channels hold and the
  // updates unread, 99+ past that.
  const waiting = quiet
    ? 0
    : updates +
      (channels ?? []).reduce((sum, channel) => sum + (channel.state?.unreadMentionCount ?? 0), 0);
  const content = (
    <RailItemContent
      glyph="inbox"
      label={t('inbox.title')}
      {...(waiting > 0
        ? {
            signal: {
              kind: 'count' as const,
              text:
                waiting > INBOX_COUNT_MAX ? t('sidebar.questions.many') : format.number(waiting),
            },
          }
        : {})}
    />
  );
  return (
    <Tooltip content={t('inbox.title')} side="right">
      <Link
        to="inbox"
        params={{ slug: workspace.slug }}
        aria-current={current ? 'page' : undefined}
        // The rail's one Tab stop lands here while the inbox is the page (D-437).
        data-rove="inbox"
        {...(current ? { 'data-rove-current': '' } : {})}
        className={railItemClasses(current)}
      >
        {content}
      </Link>
    </Tooltip>
  );
};
