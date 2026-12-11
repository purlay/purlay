/**
 * A guest let into some channels of a workspace by the real named invitation services (D-300), on this run's scratch
 * database only: what a test of what a guest sees needs, the guests' own and the item references' (D-391).
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = join(import.meta.dirname, '../../..');

/** Runs the actual named/verified invitation services on this project's scratch DB, never a production path. */
export const admitGuest = async (
  database: string,
  workspaceId: string,
  ownerId: string,
  guestId: string,
  channelIds: readonly string[],
): Promise<void> => {
  if (!/^\/purlay_e2e_[a-zA-Z0-9_]+$/.test(new URL(database).pathname))
    throw new Error('Guest browser fixture needs a scratch database');
  await run(
    'bun',
    [
      '--no-env-file',
      '-e',
      `
    import { createDatabase } from './packages/db/src/index.ts';
    import { systemClock } from './apps/api/src/platform/clock.ts';
    import { requireWorkspaceMembership } from './apps/api/src/platform/tenancy.ts';
    import { chatWorkspaceChannels } from './apps/api/src/features/chat/channels/workspace-channels.ts';
    import { createGuestInvitation } from './apps/api/src/modules/workspaces/guest-invitations.ts';
    import { acceptInvitation } from './apps/api/src/modules/workspaces/invitations.ts';
    const url = new URL(process.env.DATABASE_URL);
    if (!/^\\/purlay_e2e_[a-zA-Z0-9_]+$/.test(url.pathname)) throw new Error('Not a scratch database');
    const db = createDatabase({ connectionString: url.toString(), poolSize: 1 });
    try {
      await db.transaction().execute(async (tx) => {
        const recipient = await tx.updateTable('users').set({ email_verified: true })
          .where('id', '=', process.env.GUEST_USER_ID).returning('email').executeTakeFirstOrThrow();
        const owner = await requireWorkspaceMembership(tx, process.env.GUEST_OWNER_ID, process.env.GUEST_WORKSPACE_ID);
        const invitation = await createGuestInvitation(tx, systemClock, owner,
          { email: recipient.email, channelIds: JSON.parse(process.env.GUEST_CHANNEL_IDS), accessExpiresAt: null }, chatWorkspaceChannels);
        await acceptInvitation(tx, systemClock, process.env.GUEST_USER_ID, invitation.token, undefined, chatWorkspaceChannels, true);
      });
    } catch { console.error('Guest fixture admission failed'); process.exitCode = 1; }
    finally { await db.destroy(); }
  `,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        DATABASE_URL: database,
        GUEST_WORKSPACE_ID: workspaceId,
        GUEST_OWNER_ID: ownerId,
        GUEST_USER_ID: guestId,
        GUEST_CHANNEL_IDS: JSON.stringify(channelIds),
      },
      maxBuffer: 64 * 1024,
    },
  );
};
