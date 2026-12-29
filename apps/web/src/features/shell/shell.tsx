/**
 * The signed-in frame: who, which workspace, the realtime connection, and the three regions
 * every screen sits beside — the rail, the sidebar and the main column (`UX.md` §2, D-110).
 *
 * Flat: the rail and the sidebar share the navigation tone, the main column is the window's
 * ground, and one hairline divides them. The main column is what every screen renders into.
 *
 * The order is the dependency order: a person (or the sign-in screen) before a
 * workspace, a workspace before the connection (which watches *its* channels), the
 * connection before any screen that sends. A screen below this may use `useSession`,
 * `useWorkspace`, `useEngine` and the data hooks without asking whether they are
 * ready.
 */
import { RealtimeProvider } from '../../realtime/realtime-provider';
import { Main } from '../../ui/main';
import { SessionGate } from '../session/session';
import { ConnectionBar } from './connection-bar';
import { ReleaseNotesOnce } from '../about/release-notes-once';
import { LostSends } from './lost-sends';
import { ScreenBoundary } from './failure-boundary';
import { PasswordLinkNotice } from './password-link-notice';
import { UpdateBar } from './update-bar';
import { DeepWorkBar, DeepWorkProvider } from './deep-work';
import { ScheduledDeletions } from './scheduled-deletions';
import { GlobalKeys } from './global-keys';
import { WhenRun } from './module-gate';
import { NotFound } from './not-found';
import { NavProvider, useNav } from './nav';
import { OverlayProvider } from './overlay';
import { SidebarSlot } from './sidebar-slot';
import { BackgroundAlerts } from '../alerts/background-alerts';
import { AttentionReporter } from './attention';
import { PresenceReader } from './presence-reader';
import { TabTitle } from './tab-title';
import { WorkspaceScopeProvider } from './workspace';
import { ModuleLayer } from '../../modules/module-layer';
import { WorkspaceAccessGuard } from './workspace-access-guard';
import { SaveIntentsProvider } from '../chat/saved/save-toggle';
import { OutboxProvider } from '../chat/composer/uploads';

/**
 * The screen beside the sidebar. While the narrow overlay covers it, it is hidden from a screen reader as a whole. The dialog
 * hides the page once, as it opens, and leaves every live region's ancestors readable (the composer's, the feed's), so a screen
 * drawn anew under the open overlay — a restored channel's conversation in place of its notice — was readable behind it, its
 * header and toggle included (#1839). The screen's live regions (the connection bar's, the composer's, the feed's) are silent
 * with it while the overlay is open, as a modal's page is; the toasts are outside it and still speak. `aria-hidden` rather than
 * `inert`: no style reads it, so opening the overlay restyles nothing, and the attribute is gone as the overlay starts to close,
 * before the focus is given back to the toggle.
 */
const Work = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => {
  const covered = useNav()?.open === true;
  return (
    <div
      data-shell="work"
      aria-hidden={covered ? true : undefined}
      className="flex min-w-0 flex-1 flex-col overflow-hidden"
    >
      {children}
    </div>
  );
};

export const Shell = ({
  slug,
  children,
}: {
  readonly slug: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <SessionGate>
    <WorkspaceScopeProvider slug={slug} notFound={<NotFound />}>
      <WorkspaceAccessGuard>
        <RealtimeProvider>
          <OutboxProvider>
            <OverlayProvider>
              <SaveIntentsProvider>
                <DeepWorkProvider>
                  <GlobalKeys />
                  <TabTitle />
                  <WhenRun module="chat">
                    <BackgroundAlerts />
                    <PresenceReader />
                    <AttentionReporter />
                    <LostSends />
                  </WhenRun>
                  <ReleaseNotesOnce />
                  <ModuleLayer />
                  <NavProvider>
                    {/* The frame is the window and never scrolls the page: only the regions inside it scroll. Positioned and
                        clipped, it is also where an absolutely placed descendant is measured from, so text kept for a screen
                        reader deep in a scrolled list (a project's health, VisuallyHidden) cannot stretch the document. */}
                    <div
                      data-shell="frame"
                      className="relative flex h-screen overflow-clip bg-surface-100 text-ink"
                    >
                      <SidebarSlot />
                      <Work>
                        <ConnectionBar />
                        <UpdateBar />
                        <PasswordLinkNotice />
                        <DeepWorkBar />
                        <ScheduledDeletions />
                        <Main className="flex min-h-0 flex-1 flex-col">
                          <ScreenBoundary>{children}</ScreenBoundary>
                        </Main>
                      </Work>
                    </div>
                  </NavProvider>
                </DeepWorkProvider>
              </SaveIntentsProvider>
            </OverlayProvider>
          </OutboxProvider>
        </RealtimeProvider>
      </WorkspaceAccessGuard>
    </WorkspaceScopeProvider>
  </SessionGate>
);
