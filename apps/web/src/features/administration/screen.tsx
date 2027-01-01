import { ServerPushCard } from './push';
/** Workspace-independent administration. Only the session's server administrator reaches its queries. */
import { useSignOut } from '../shell/sign-out';
import { Backups } from './backups';
import { ServerPreferencesCard } from './preferences';
import { lazy, Suspense, useId, useState } from 'react';
import { Icon, type GlyphName } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { Main } from '../../ui/main';
import { cn } from '../../ui/cn';
import type { ModuleAdministration } from '../../modules/manifest';
import { administrationOf } from '../../modules/registry';
import { loadedPage } from '../settings/settings-screen';
import { navRowAwayClasses, navRowClasses, navRowHereClasses } from '../../ui/nav-row';
import { useSession } from '../session/session';
import { NotFound } from '../shell/not-found';
import { GitHubCard } from '../settings/pages/server-channels';
import { GoogleCard } from '../settings/pages/server-google';
import { OidcCard } from '../settings/pages/server-oidc';
import { GitHubAppCard } from '../settings/pages/server-github-app';
import {
  CreatorsCard,
  PolicyCard,
  SessionLifetimeCard,
  SignInPolicyCard,
} from '../settings/pages/server-policies';
import { ServerSettingsState } from '../settings/pages/server';
import { EmailSection } from './email';
import { Audit } from './audit';
import { Overview, Operations, DeploymentInventory } from './status';
import { SectionPage } from './section-page';
import { Users } from './users';
import { useWaitingReadAgain, WaitingAccounts } from './waiting-accounts';
import { WorkspacePage } from './workspace-page';
import { Workspaces, WorkspacesSection } from './workspaces';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';

// Opened a few times a year, by one person: its own chunk, so the console's does not carry it.
const Modules = lazy(async () => ({ default: (await import('./modules')).Modules }));

const sections = [
  'overview',
  'users',
  'workspaces',
  'modules',
  'security',
  'email',
  'data',
  'integrations',
  'operations',
  'audit',
] as const;
type Section = (typeof sections)[number];

/** The mark beside each section's name, from the same set the settings' navigation draws from. */
const glyphs: Readonly<Record<Section, GlyphName>> = {
  overview: 'info',
  users: 'person',
  workspaces: 'groups',
  modules: 'integration',
  security: 'shield',
  email: 'notifications',
  data: 'table',
  integrations: 'link',
  operations: 'settings',
  audit: 'audit',
};
/** One section as the navigation and the page draw it, the core's or a module's. */
interface Entry {
  readonly id: string;
  readonly label: ModuleAdministration['label'];
  readonly body: ModuleAdministration['body'];
  readonly glyph: GlyphName;
  /** The whole page under the navigation, its title too. */
  readonly draw: () => React.JSX.Element;
}

const Configuration = ({
  section,
}: {
  readonly section: 'security' | 'email' | 'integrations';
}): React.JSX.Element => {
  const runsChat = useSession().modules.includes('chat');
  const { t } = useI18n();
  return (
    <ServerSettingsState>
      {(view) =>
        section === 'security' ? (
          <>
            <GitHubCard view={view} />
            <GoogleCard view={view} />
            <OidcCard view={view} />
            {/* Who may make an account, and on what terms it is let in: one question, two cards side by side. */}
            <PolicyCard view={view} />
            <ServerPreferencesCard />
            <SignInPolicyCard view={view} />
            <SessionLifetimeCard view={view} />
            <CreatorsCard view={view} />
          </>
        ) : section === 'email' ? (
          <EmailSection view={view} />
        ) : (
          <>
            {runsChat ? (
              <GitHubAppCard view={view} />
            ) : (
              <p className="text-body text-ink-muted">{t('admin.integrationDisabled')}</p>
            )}
            <DeploymentInventory />
          </>
        )
      }
    </ServerSettingsState>
  );
};
const Deferred = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Suspense
      fallback={
        <LoadingStatus label={t('common.loading')}>
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      }
    >
      {children}
    </Suspense>
  );
};
const Content = ({
  section,
}: {
  readonly section: Exclude<Section, 'users' | 'workspaces'>;
}): React.JSX.Element => {
  switch (section) {
    case 'overview':
      return (
        <>
          <Overview />
          <ServerPreferencesCard identity />
        </>
      );
    case 'modules':
      return (
        <Deferred>
          <Modules />
        </Deferred>
      );
    case 'email':
      return (
        <>
          <ServerPushCard />
          <Configuration section={section} />
        </>
      );
    case 'security':
    case 'integrations':
      return <Configuration section={section} />;
    case 'data':
      return <Workspaces dataOnly />;
    case 'operations':
      return (
        <>
          <Backups />
          <Operations />
          <DeploymentInventory />
        </>
      );
    case 'audit':
      return <Audit />;
  }
};
/** A module's own section, by its loader (D-479). */
const ModuleSection = ({ load }: Pick<ModuleAdministration, 'load'>): React.JSX.Element => {
  const Page = loadedPage(load);
  return (
    <Deferred>
      <Page />
    </Deferred>
  );
};

/** The core's sections, with the ones the running modules add after Workspaces, where whom the server holds ends. */
const entriesOf = (modules: readonly string[]): readonly Entry[] =>
  sections.flatMap((id) => {
    const entry: Entry = {
      id,
      label: `admin.${id}`,
      body: `admin.${id}.body`,
      glyph: glyphs[id],
      // The people's page and the workspaces' draw their own titles, whose action opens what the page holds.
      draw: () =>
        id === 'users' ? (
          <Users />
        ) : id === 'workspaces' ? (
          <WorkspacesSection />
        ) : (
          <SectionPage label={`admin.${id}`} body={`admin.${id}.body`}>
            <Content section={id} />
          </SectionPage>
        ),
    };
    return id === 'workspaces'
      ? [
          entry,
          ...administrationOf(modules).map((own) => ({
            ...own,
            draw: (): React.JSX.Element => (
              <SectionPage label={own.label} body={own.body}>
                <ModuleSection load={own.load} />
              </SectionPage>
            ),
          })),
        ]
      : [entry];
  });

export const AdministrationScreen = ({
  section,
  workspaceId,
}: {
  readonly section: string;
  /** One workspace's page, under the workspaces' section (D-567). */
  readonly workspaceId?: string | undefined;
}): React.JSX.Element => {
  const session = useSession();
  const leave = useSignOut();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const navId = useId();
  const entries = entriesOf(session.modules);
  const shown = entries.find((entry) => entry.id === section);
  useWaitingReadAgain(section);
  if (!session.isServerAdmin || shown === undefined) return <NotFound />;
  return (
    <div className="flex min-h-screen bg-surface-000 text-ink max-narrow:flex-col">
      <aside className="flex w-sidebar shrink-0 flex-col narrow:sticky narrow:top-0 narrow:h-screen narrow:border-r-hairline border-border-subtle bg-nav-surface max-narrow:w-full max-narrow:border-b-hairline">
        <div className="flex h-header shrink-0 items-center justify-between gap-3 border-b-hairline border-nav-border px-4">
          <p className="text-title text-nav-ink">{t('admin.title')}</p>
          <span className="hidden max-narrow:inline-flex max-narrow:items-center max-narrow:gap-2">
            {/* The sections are closed on a phone: the count is said beside what opens them. */}
            {!open && <WaitingAccounts />}
            <Button
              aria-expanded={open}
              aria-controls={navId}
              onClick={() => {
                setOpen((value) => !value);
              }}
            >
              {t('admin.menu')}
            </Button>
          </span>
        </div>
        <nav
          id={navId}
          aria-label={t('admin.nav')}
          className={cn(
            'flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pt-2 pb-4',
            !open && 'max-narrow:hidden',
          )}
        >
          <Link to="home" className={cn(navRowClasses, navRowAwayClasses)}>
            <Icon name="back" />
            <span className="min-w-0 flex-1 truncate">{t('admin.back')}</span>
          </Link>
          <div className="my-2 border-t-hairline border-nav-border" />
          {entries.map(({ id: item, label, glyph }) => (
            <Link
              key={item}
              to="serverSection"
              params={{ section: item }}
              aria-current={item === section ? 'page' : undefined}
              onClick={() => {
                setOpen(false);
              }}
              className={cn(
                navRowClasses,
                item === section ? navRowHereClasses : navRowAwayClasses,
              )}
            >
              <Icon name={glyph} />
              <span className="min-w-0 flex-1 truncate">{t(label)}</span>
              {item === 'users' && <WaitingAccounts />}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => {
              leave('here');
            }}
            className={cn(navRowClasses, navRowAwayClasses, 'mt-auto')}
          >
            <Icon name="sign-out" />
            <span className="min-w-0 flex-1 truncate text-left">{t('user.signOut')}</span>
          </button>
        </nav>
      </aside>
      <Main
        key={workspaceId ?? section}
        className="min-w-0 flex-1 px-10 pt-10 pb-16 max-narrow:px-4 max-narrow:pt-6 max-narrow:pb-10"
      >
        {workspaceId === undefined ? shown.draw() : <WorkspacePage id={workspaceId} />}
      </Main>
    </div>
  );
};
