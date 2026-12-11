/** What a referred item looks like and where it opens, the same on its chip and on its card (D-391). */
import type { ReferencedItem, StatusTone } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { NO_PROJECT_ID, projectItemHref } from '../../../router/project-addresses';
import type { StatusShape } from '../../../ui/status-glyph';

/** The look an item's status has, or its state's where it has no status: a done item is green with a check. */
export const lookOf = (
  item: ReferencedItem,
): { readonly tone: StatusTone; readonly shape: StatusShape } => ({
  tone: item.statusTone ?? (item.state === 'done' ? 'green' : 'neutral'),
  shape: item.statusGlyph ?? (item.state === 'done' ? 'check' : 'dashed'),
});

/** The status in words: its name, or its state's where it has none ("Not done", never "Open", which is the card's button). */
export const statusWords = (item: ReferencedItem, t: Translate): string =>
  item.statusName ??
  t(item.state === 'done' ? 'projects.items.state.done' : 'reference.state.open');

/** Where the item opens: its project's screen with its panel, or the items with no project's. */
export const itemAddress = (slug: string, item: ReferencedItem): string =>
  projectItemHref(slug, item.projectId ?? NO_PROJECT_ID, item.id);
