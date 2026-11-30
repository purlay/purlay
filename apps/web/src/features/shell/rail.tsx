/**
 * The rail: the places you go, down the window's left edge (D-110).
 *
 * The workspace is not on it: its mark and name head the sidebar beside it, the one door to the
 * workspace menu (D-206). Every entry is a route or a menu that exists without the rail — it adds
 * no destination. At its foot a gear opens Settings (D-146), which the account menu and the palette also open. Its top
 * is an empty strip the desktop shell will draw its window controls over (D-14). Below the narrow
 * breakpoint it is not in the layout: it opens with the sidebar, in the same overlay.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { noticesOf, running, type RailEntry as Entry } from '../../modules/registry';
import { useUpdatesUnread } from '../../data/queries';
import { useDeepWork } from './deep-work';
import { Icon } from '../../components/icon';
import { moduleOf, type RouteName } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { Tooltip } from '../../ui/tooltip';
import { InboxLink } from '../chat/inbox/inbox-link';
import { OpenQuestionsLink } from '../chat/sidebar/open-questions-link';
import { RailItemContent, railDoorClasses, railItemClasses } from './rail-item';
import { useModules } from '../session/session';
import { useWorkspace } from './workspace';

/**
 * A product's door (design §6.10): its glyph with its name under it, so the products read as a choice and not as places
 * among places. Marked while any screen of its module is open, as a section is, since the screen's own row or tab is the
 * page; its route may be the core's front door (chat's opens the channel you were last in).
 */
const DoorLink = ({
  entry,
  module,
}: {
  readonly entry: Entry;
  readonly module: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const current =
    match.name === entry.route || (match.name !== 'notFound' && moduleOf(match.name) === module);
  return (
    <Link
      to={entry.route}
      params={{ slug: workspace.slug }}
      {...(current ? { 'aria-current': 'true' as const } : {})}
      className={railDoorClasses(current)}
    >
      <Icon name={entry.glyph} size="lg" />
      {/* A name longer than the door wraps, hyphenated in the page's language, rather than run into the rail's edge. */}
      <span className="max-w-full px-1 text-center text-caption break-words hyphens-auto">
        {t(entry.label)}
      </span>
    </Link>
  );
};

/** Settings (D-146): the person's Profile page first, the workspace's pages beside it. */
const SettingsLink = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const current = match.name === 'settings' || match.name === 'settingsHome';
  return (
    <Tooltip content={t('settings.label')} side="right">
      <Link
        to="settingsHome"
        params={{ slug: workspace.slug }}
        // A section, not the page itself: the open channel's row, or the settings page, is the page,
        // and two links that both say "current page" leave a screen reader unsure which.
        {...(current ? { 'aria-current': 'true' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent glyph="settings" label={t('settings.label')} />
      </Link>
    </Tooltip>
  );
};

/**
 * The core's Updates (design §8.1), where the workspace has no chat to show them in its inbox and a module it runs writes
 * them: a link with a dot while one waits unread, said in words, and nothing in Deep Work, as the inbox's dot does.
 */
const UpdatesLink = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const unread = useUpdatesUnread(workspace.id, true);
  const quiet = useDeepWork().until !== null;
  const current = match.name === 'updates';
  return (
    <Tooltip content={t('inbox.category.updates')} side="right">
      <Link
        to="updates"
        params={{ slug: workspace.slug }}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent
          glyph="notifications"
          label={t('inbox.category.updates')}
          {...(unread > 0 && !quiet
            ? { signal: { kind: 'dot' as const, words: t('sidebar.unread') } }
            : {})}
        />
      </Link>
    </Tooltip>
  );
};

/** A place that is a link and no more: the page it opens is the one it says it is on. */
const PlaceLink = ({ entry }: { readonly entry: Entry }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const current = match.name === entry.route;
  return (
    <Tooltip content={t(entry.label)} side="right">
      <Link
        to={entry.route}
        params={{ slug: workspace.slug }}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent glyph={entry.glyph} label={t(entry.label)} />
      </Link>
    </Tooltip>
  );
};

/**
 * The places that are more than a link — a dot, a count, a panel — and so draw themselves, by the route they are
 * on the rail for. Every other entry a manifest lists is a `PlaceLink`.
 */
const OWN_ITEMS: Partial<Record<RouteName, () => React.JSX.Element>> = {
  inbox: InboxLink,
  questions: OpenQuestionsLink,
};

const RailItem = ({ entry }: { readonly entry: Entry }): React.JSX.Element => {
  const Own = OWN_ITEMS[entry.route];
  return Own === undefined ? <PlaceLink entry={entry} /> : <Own />;
};

interface RailProps {
  /** Inside the narrow window's overlay: as tall as the panel. */
  readonly overlay?: boolean;
}

export const Rail = ({ overlay = false }: RailProps): React.JSX.Element => {
  const { t } = useI18n();
  const modules = useModules();
  // The core's own place, Updates, where chat is not there to hold them (`UpdatesLink`).
  const core = !modules.includes('chat') && Object.keys(noticesOf(modules)).length > 0;
  const entries = running(modules).flatMap((module) =>
    module.rail.map((entry: Entry) => ({ module: module.id, entry })),
  );
  const doors = entries.filter(({ entry }) => 'door' in entry);
  const places = entries.filter(({ entry }) => !('door' in entry));
  return (
    <nav
      aria-label={t('rail.label')}
      className={
        overlay
          ? 'flex h-full w-rail shrink-0 flex-col items-center bg-nav-rail pb-3'
          : 'flex w-rail shrink-0 flex-col items-center border-r-hairline border-nav-border bg-nav-rail pb-3'
      }
    >
      {/* The first door sits level with the workspace's name in the sidebar's band and the screen's header. The products
          come first, a hairline under them, then the places, one column of squares a step apart; the gear at the foot
          sits level with the account's row beside it. */}
      <div className="flex flex-col items-center gap-1 self-stretch px-1 pt-2">
        {doors.map(({ module, entry }) => (
          <DoorLink key={`${module}.${entry.route}`} module={module} entry={entry} />
        ))}
      </div>
      {places.length > 0 || core ? (
        <>
          <div
            role="separator"
            className="mx-2 my-2 self-stretch border-t-hairline border-nav-border"
          />
          <div className="flex flex-col items-center gap-2">
            {places.map(({ module, entry }) => (
              <RailItem key={`${module}.${entry.route}`} entry={entry} />
            ))}
            {core && <UpdatesLink />}
          </div>
        </>
      ) : null}
      <div className="mt-auto">
        <SettingsLink />
      </div>
    </nav>
  );
};
