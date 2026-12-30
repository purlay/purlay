/**
 * A person's profile as the people of a workspace read it, beside the person (D-131): its columns, and what they say at an
 * instant. The person's own change of it is `users/profile.ts`.
 */
import type { Profile } from '@purlay/types';

/** The columns a profile is read from, beside a user's others. */
export const PROFILE_COLUMNS = [
  'users.title',
  'users.time_zone',
  'users.status_text',
  'users.status_emoji',
  'users.status_until',
] as const;

export interface ProfileRow {
  readonly title: string | null;
  readonly time_zone: string | null;
  readonly status_text: string | null;
  readonly status_emoji: string | null;
  readonly status_until: Date | string | null;
}

/**
 * Whether the person's name is GitHub's (D-235): an account GitHub made and never connected otherwise —
 * the account `identity.ts#recordGitHubSignIn` writes GitHub's name onto at every sign-in. Any other
 * account's name is its own.
 */
export const isNameGitHubs = (row: {
  readonly github_id: string | null;
  readonly github_connected_at: unknown;
}): boolean => row.github_id !== null && row.github_connected_at === null;

/** Whether the row's status line has cleared itself by `now` (D-330). */
const statusOver = (row: ProfileRow, now: Date): boolean =>
  row.status_until !== null && new Date(row.status_until).getTime() <= now.getTime();

/** The profile as it reads at `now`: a status line past its end is no line at all (D-330). */
export const asProfile = (row: ProfileRow, now: Date): Profile => {
  const over = statusOver(row, now);
  return {
    title: row.title,
    timeZone: row.time_zone,
    status: over ? null : row.status_text,
    statusEmoji: over ? null : row.status_emoji,
    statusUntil:
      over || row.status_until === null ? null : new Date(row.status_until).toISOString(),
  };
};
