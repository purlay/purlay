/**
 * The audit trail's sentence for a shared view made, changed, renamed, shared, made personal or deleted, by its own words: a
 * project's (D-377), or one over all the workspace's items, which is recorded on the workspace (D-547). A personal view is never
 * recorded.
 */
import type { AuditAction, AuditEntry } from '@purlay/types';
import type { Translate } from '../../../i18n/types';

export type SavedViewAction = Extract<AuditAction, `saved_view.${string}`>;

type Act = 'created' | 'updated' | 'renamed' | 'shared' | 'unshared' | 'deleted';

const actOf = (action: SavedViewAction, { from, to }: AuditEntry['metadata']): Act => {
  switch (action) {
    case 'saved_view.created':
      return 'created';
    case 'saved_view.updated':
      return from === undefined ? 'updated' : 'renamed';
    case 'saved_view.shared':
      return to === 'false' ? 'unshared' : 'shared';
    case 'saved_view.deleted':
      return 'deleted';
  }
};

export const savedViewSentence = (
  t: Translate,
  action: SavedViewAction,
  actor: string,
  { metadata, targetType }: Pick<AuditEntry, 'metadata' | 'targetType'>,
): string => {
  const act = actOf(action, metadata);
  const names = { actor, name: metadata['name'] ?? '', from: metadata['from'] ?? '' };
  return targetType === 'workspace'
    ? t(`audit.action.workspace_view.${act}`, names)
    : t(`audit.action.saved_view.${act}`, names);
};
