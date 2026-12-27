/**
 * Making an item on a project's screen: which kinds the person may make, the one New item makes by default, and what is open to
 * make one in, the quick add row (`add-item-row.tsx`) or the dialog that asks for it in full.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ProjectDetail } from '@purlay/types';
import { useRoute } from '../../router/router-provider';
import { useSession } from '../session/session';
import { NEW_PARAM, asksNewItem } from './new-item';
import { fallbackOrder, newItemContext, newItemKindOptions } from './new-item-kinds';
import { useRememberedChoice } from './parts/remembered-choice';
import { stageType, typesToAdd, type WorkRights } from './project-work';
import { useGo } from './screen-address';
import type { NewItemChoice } from './views/view-row';

type ItemType = ProjectDetail['types'][number];

/** What makes an item: the type it is open on, or `null` while it is shut. */
interface MakesItem {
  readonly typeId: string | null;
  readonly open: (typeId: string) => void;
  readonly close: () => void;
}

export interface NewItems {
  /** The types the person may make here, in the project's order. */
  readonly types: readonly ItemType[];
  /** The type New item makes by default; none where the person may make no item. */
  readonly kind: ItemType | undefined;
  /** The project's stage or other container, where the person may add one. */
  readonly container: ItemType | undefined;
  /** The toolbar's New item, which opens the dialog; none where the person may make no item. */
  readonly choice: NewItemChoice | null;
  /** The add row: a task from C or the palette, a stage from Add stage. */
  readonly row: MakesItem;
  /** Opens the add row on the kind New item makes; none where the person may make no item. */
  readonly addOne: (() => void) | undefined;
  readonly dialog: MakesItem;
}

const useMakesItem = (): MakesItem => {
  const [typeId, open] = useState<string | null>(null);
  return useMemo(
    () => ({
      typeId,
      open,
      close: (): void => {
        open(null);
      },
    }),
    [typeId],
  );
};

export const useNewItems = (
  projectId: string,
  project: ProjectDetail | undefined,
  rights: WorkRights,
): NewItems => {
  const { user } = useSession();
  const { search } = useRoute();
  const go = useGo();
  const row = useMakesItem();
  const dialog = useMakesItem();
  const types = useMemo(
    () => (project === undefined ? [] : typesToAdd(project, rights)),
    [project, rights],
  );
  // New item makes the kind the person last chose in this project, else the first type that holds nothing (a task) (buttons v1
  // §7); Add stage, the project's stage or other container.
  const kindOrder = useMemo(() => fallbackOrder(types), [types]);
  const [kindId, chooseKind] = useRememberedChoice(user.id, newItemContext(projectId), kindOrder);
  const kind = types.find((type) => type.id === kindId);
  const container =
    project === undefined ? undefined : types.find((type) => type.id === stageType(project)?.id);
  const options = useMemo(() => newItemKindOptions(types), [types]);
  const choice = useMemo(
    (): NewItemChoice | null =>
      kind === undefined
        ? null
        : { options, defaultId: kind.id, onRun: dialog.open, onChoose: chooseKind },
    [kind, options, dialog.open, chooseKind],
  );
  // The palette's New item lands here with `?new=item`: the add row opens, and the address forgets it (Back does not reopen it).
  const asked = asksNewItem(search);
  useEffect(() => {
    if (!asked || project === undefined) return;
    go({ [NEW_PARAM]: null }, true);
    if (kind !== undefined) row.open(kind.id);
  }, [asked, project, kind, go]);
  const addOne =
    rights.edit && kind !== undefined
      ? (): void => {
          row.open(kind.id);
        }
      : undefined;
  return { types, kind, container, choice, row, addOne, dialog };
};
