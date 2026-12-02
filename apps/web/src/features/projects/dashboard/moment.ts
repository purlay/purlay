/**
 * Whether the dashboard's load moment has played in this session (owner, 2026-12-02): it plays once, on the first answer, and
 * never on a return from the Table, a remount or a refetch. Kept per workspace in the tab's session storage, and in memory
 * where that storage is refused, so a reload of the tab does not replay it either.
 */
const KEY = 'purlay.projects.dashboard.moment';
const playedHere = new Set<string>();

export const momentPlayed = (workspaceId: string): boolean => {
  if (playedHere.has(workspaceId)) return true;
  try {
    return sessionStorage.getItem(`${KEY}.${workspaceId}`) === '1';
  } catch {
    return false;
  }
};

export const markMomentPlayed = (workspaceId: string): void => {
  playedHere.add(workspaceId);
  try {
    sessionStorage.setItem(`${KEY}.${workspaceId}`, '1');
  } catch {
    // Storage refused (a private window): the memory above still keeps it for this page.
  }
};
