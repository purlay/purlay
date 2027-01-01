/**
 * `/` — somewhere to go, or somewhere to start.
 *
 * A person with a workspace is sent to the first one (`replace`, so Back does not
 * land on a page that only redirects). A person with none sees why, on a card with the product's
 * mark like the sign-in screen it follows (D-100): with a form to make the first where this server
 * would let them, and otherwise told to ask for an invitation — never a form that would be refused
 * (D-155). The same form is the workspace menu's **Create workspace…**, for a person who has one
 * already and may make another (D-124).
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useRefetchOnWindowFocus } from '../../data/use-refetch-on-window-focus';
import { LazyCreateWorkspace } from './create-workspace-load';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useLocationNow, useRoute } from '../../router/router-provider';
import { announceArrival } from './arrival';
import { browserReturnStorage, forgetReturnPlace } from './return-place';
import { Button } from '../../ui/button';
import { LogoMark } from '../../ui/notice';
import { PasswordLinkNotice } from './password-link-notice';
import { useSignOut } from './sign-out';
import { ScheduledDeletions } from './scheduled-deletions';
import { useSession } from '../session/session';
import { frontDoorTarget, waitingInThisTab } from './front-door';
import { StandaloneScreen } from './standalone';

export { SLUG, slugOf } from './workspace-slug';

export const Home = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const { user, memberships, mayCreateWorkspace, isServerAdmin } = useSession();
  const { navigate } = useRoute();
  const locationNow = useLocationNow();
  const signOut = useSignOut();
  // No workspace, no connection to be told over: one made for the person meanwhile is read as the window comes back (D-567).
  const client = useQueryClient();
  useRefetchOnWindowFocus(
    (options) => client.invalidateQueries({ queryKey: keys.me, exact: true }, options),
    memberships.length === 0,
  );
  // Read once: what waits is taken up by the screen it leads to, and must not change the way there meanwhile.
  const [waiting] = useState(() => waitingInThisTab(user.id));
  const target = frontDoorTarget(waiting, memberships);
  const leadsTo = target.to === 'stay' ? null : target.href;
  const returnedFor = target.to === 'back' ? target.act : null;

  useEffect(() => {
    forgetReturnPlace(browserReturnStorage());
    if (leadsTo === null) return;
    navigate(leadsTo, { replace: true });
    if (returnedFor !== null) announceArrival(locationNow().match, returnedFor);
  }, [leadsTo, returnedFor, navigate, locationNow]);

  if (leadsTo !== null) return null;
  return (
    <StandaloneScreen placement="top">
      <div className="flex w-full max-w-dialog flex-col gap-6 rounded-overlay border-hairline border-border-subtle bg-surface-100 p-8 shadow-card">
        <LogoMark />
        <PasswordLinkNotice />
        {/* An owner whose last workspace is being deleted can still keep it from here (D-242). */}
        {isServerAdmin && (
          <Button
            onClick={() => {
              navigate(href('serverHome'));
            }}
          >
            {t('admin.title')}
          </Button>
        )}
        <ScheduledDeletions />
        {mayCreateWorkspace ? (
          <>
            <section className="flex flex-col gap-2">
              <h1 className="text-display">{t('workspace.none.title')}</h1>
              <p className="text-body text-ink-muted">{t('workspace.none.body')}</p>
            </section>
            <LazyCreateWorkspace />
          </>
        ) : (
          <section className="flex flex-col gap-2">
            <h1 className="text-display">{t('workspace.closed.title')}</h1>
            <p className="text-body text-ink-muted">{t('workspace.closed.body')}</p>
          </section>
        )}
        {/* No workspace, no shell: the account and the way out are here or nowhere (D-534). */}
        <div className="flex flex-wrap gap-2 border-t-hairline border-border-subtle pt-6">
          <Button
            onClick={() => {
              navigate(href('account'));
            }}
          >
            {t('settings.account.title')}
          </Button>
          <Button
            glyph="sign-out"
            onClick={() => {
              signOut('here');
            }}
          >
            {t('user.signOut')}
          </Button>
        </div>
      </div>
    </StandaloneScreen>
  );
};
