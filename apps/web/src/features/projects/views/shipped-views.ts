/**
 * The view types this build draws (D-397). The server accepts every kind in `BUILT_PROJECT_VIEW_KINDS`, which runs ahead of
 * the screens: a saved view of a kind not listed here is left out of the bar, and the "+ View" menu keeps it disabled with
 * the release it comes in. A stage that ships a screen adds its kind here, to `PROJECT_VIEWS` and out of `UPCOMING_VIEWS`.
 */
import type { ProjectViewKind } from '@purlay/types';

export const SHIPPED_VIEW_KINDS = [
  'list',
  'board',
  'timeline',
  'calendar',
] as const satisfies readonly ProjectViewKind[];
export type ShippedViewKind = (typeof SHIPPED_VIEW_KINDS)[number];

export const isShippedViewKind = (kind: string): kind is ShippedViewKind =>
  (SHIPPED_VIEW_KINDS as readonly string[]).includes(kind);
