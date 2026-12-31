/** What a view's id says of it: whether it is a standard view, and the name it is called by. */
import type { Translate } from '../../../i18n/types';
import { PROJECT_VIEWS, standardView } from './project-views';
import type { BarView } from './saved-views';
import type { ShippedViewKind } from './shipped-views';

export const isStandardId = (id: string): id is ShippedViewKind =>
  PROJECT_VIEWS.some((view) => view.id === id);

/** A view's name by its id: a standard view's words, or a saved view's name. */
export const nameOf = (t: Translate, views: readonly BarView[], id: string): string =>
  isStandardId(id)
    ? t(standardView(id).label)
    : (views.find((view) => view.id === id)?.name ?? t(standardView('list').label));
