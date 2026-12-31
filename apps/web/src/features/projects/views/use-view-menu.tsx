/** The menu of a view's tab by its id, one function while nothing it says changes: the bar is memoised on it. */
import { useCallback } from 'react';
import type { BarView } from './saved-views';
import { ViewMenu, type ViewMenuProps } from './view-menu';

export type ViewMenuInputs = Omit<ViewMenuProps, 'id' | 'view'> & {
  readonly viewOf: (id: string) => BarView | undefined;
};

export const useViewMenu = ({
  viewOf,
  defaults,
  rights,
  nameOfPerson,
  pathname,
  rename,
  duplicate,
  setDefault,
  share,
  partIds,
  move,
  remove,
}: ViewMenuInputs): ((id: string) => React.ReactNode) =>
  useCallback(
    (id: string): React.ReactNode => (
      <ViewMenu
        id={id}
        view={viewOf(id)}
        defaults={defaults}
        rights={rights}
        nameOfPerson={nameOfPerson}
        pathname={pathname}
        rename={rename}
        duplicate={duplicate}
        setDefault={setDefault}
        share={share}
        partIds={partIds}
        move={move}
        remove={remove}
      />
    ),
    [
      viewOf,
      defaults,
      rights,
      nameOfPerson,
      pathname,
      rename,
      duplicate,
      setDefault,
      share,
      partIds,
      move,
      remove,
    ],
  );
