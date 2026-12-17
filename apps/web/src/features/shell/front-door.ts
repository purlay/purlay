/**
 * Where a person who has just arrived is going, in the one order there is: the invitation they hold (D-115), since it is a join
 * they started themselves; then the native application that sent them here and waits for its answer (D-191); then their first
 * workspace. `/` sends them there (`home.tsx`), and the sign-in card asks the same question to hand over to the workspace
 * without passing through it.
 */
import type { MeResponse } from '@purlay/types';
import { href } from '../../router/routes';
import { browserInvitationPorts, pendingInvitation } from '../invitations/pending';
import { browserNativePorts, pendingNativeHandoff } from '../native/pending';

/** What waits for this person in this tab. */
export interface Waiting {
  readonly invited: boolean;
  readonly asked: boolean;
}

export type FrontDoorTarget =
  | { readonly to: 'waiting' | 'workspace'; readonly href: string }
  /** No workspace and nothing waiting: the front door itself has the words for that. */
  | { readonly to: 'stay' };

export const waitingInThisTab = (): Waiting => ({
  invited: pendingInvitation(browserInvitationPorts(), window.location) !== null,
  asked: pendingNativeHandoff(browserNativePorts(), window.location) !== null,
});

export const frontDoorTarget = (
  { invited, asked }: Waiting,
  memberships: MeResponse['memberships'],
): FrontDoorTarget => {
  if (invited) return { to: 'waiting', href: href('invite') };
  if (asked) return { to: 'waiting', href: href('signInNative') };
  const slug = memberships[0]?.workspace.slug;
  return slug === undefined
    ? { to: 'stay' }
    : { to: 'workspace', href: href('workspace', { slug }) };
};
