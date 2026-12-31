/** What says how a view of one's own is made: the line under the bar, and the note beside + the first time a view is changed. */
import { useCallback, useState } from 'react';
import type { BarView } from './saved-views';
import type { SavedState } from './view-bar';

/** Where the once-only first-use hint is remembered as seen, per person. */
const HINT_SEEN = 'purlay.projects.viewsHintSeen';

const readSeen = (): ReadonlySet<string> => {
  try {
    return new Set(
      (window.localStorage.getItem(HINT_SEEN) ?? '').split(',').filter((id) => id !== ''),
    );
  } catch {
    return new Set();
  }
};
const markSeen = (userId: string): void => {
  try {
    window.localStorage.setItem(HINT_SEEN, [...readSeen(), userId].join(','));
  } catch {
    // A browser that keeps nothing shows the hint again next time: a hint, not a state that matters.
  }
};

export interface ViewHintInputs {
  readonly userId: string;
  /** Whether the line that says how a view is made is for this person. */
  readonly hintFor: boolean;
  readonly saved: SavedState;
  readonly views: readonly BarView[];
  readonly mayAdd: boolean;
  readonly modified: boolean;
}

export interface ViewHint {
  readonly emptyHint: boolean;
  readonly firstUse: boolean;
  readonly dismissHint: () => void;
}

export const useViewHint = ({
  userId,
  hintFor,
  saved,
  views,
  mayAdd,
  modified,
}: ViewHintInputs): ViewHint => {
  const [hintSeen, setHintSeen] = useState(() => readSeen().has(userId));
  const dismissHint = useCallback((): void => {
    markSeen(userId);
    setHintSeen(true);
  }, [userId]);
  // The hint comes once, at the moment it answers something: the first time a person with no view of their own changes one,
  // so it never stands over the controls of somebody only reading the project.
  // While the project has only its standard views, the line under the bar says how a view of one's own is made (D-389), and
  // stays while a view is changed, so the controls never move under the pointer; the first-use note is then not needed.
  // While the saved views are read it stands already, as it will for most projects, so the toolbar and the view under it do
  // not drop by its line when they land (D-441); a project with views of its own then takes it away. Who may make one decides
  // it, and until the project is read that is a member (`hintFor`).
  const emptyHint = hintFor && (saved === 'loading' || (saved === 'ready' && views.length === 0));
  const firstUse =
    mayAdd &&
    modified &&
    !emptyHint &&
    !hintSeen &&
    !views.some((view) => view.createdBy === userId);

  return { emptyHint, firstUse, dismissHint };
};
