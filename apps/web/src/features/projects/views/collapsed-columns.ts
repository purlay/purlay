/**
 * Which of a Board's columns are folded to a strip (addendum Q5): a person's own choice for a project, kept on this device. A store
 * that cannot be read (a private window) leaves every column open, and a choice made there lives for the page only.
 */
import { useCallback, useMemo, useState } from 'react';

const KEY = 'purlay.projects.collapsedColumns.';

const keyOf = (userId: string, projectId: string): string => `${KEY}${userId}.${projectId}`;

const read = (key: string): readonly string[] => {
  try {
    const kept = localStorage.getItem(key);
    if (kept === null) return [];
    const parsed: unknown = JSON.parse(kept);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const write = (key: string, ids: ReadonlySet<string>): void => {
  try {
    if (ids.size === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage refused: the columns fold for this page only.
  }
};

export const useCollapsedColumns = (
  userId: string,
  projectId: string,
): {
  readonly collapsed: ReadonlySet<string>;
  readonly setCollapsed: (statusId: string, collapsed: boolean) => void;
} => {
  const key = keyOf(userId, projectId);
  const [collapsed, setAll] = useState<ReadonlySet<string>>(() => new Set(read(key)));
  const setCollapsed = useCallback(
    (statusId: string, fold: boolean) => {
      setAll((was) => {
        if (was.has(statusId) === fold) return was;
        const next = new Set(was);
        if (fold) next.add(statusId);
        else next.delete(statusId);
        write(key, next);
        return next;
      });
    },
    [key],
  );
  return useMemo(() => ({ collapsed, setCollapsed }), [collapsed, setCollapsed]);
};
