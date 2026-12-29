/**
 * The audit trail's sentence for a part of a project made, renamed, changed or deleted: a label (D-439), one of its own fields or
 * an option of one (D-457), an item template (D-516), an item that repeats (D-521). Each entry carries the name before and after,
 * empty for none, but for an item that repeats, which says what was done and never its title.
 */
import type { AuditAction } from '@purlay/types';
import type { Translate } from '../../../i18n/types';

export type ProjectPartAction = Extract<
  AuditAction,
  | 'project.labels_changed'
  | 'project.fields_changed'
  | 'project.item_templates_changed'
  | 'project.item_repeats_changed'
>;

const labelSentence = (t: Translate, actor: string, from: string, to: string): string => {
  if (from === '') return t('audit.action.project.labelAdded', { actor, name: to });
  if (to === '') return t('audit.action.project.labelDeleted', { actor, name: from });
  return t('audit.action.project.labels_changed', { actor, from, to });
};

const fieldSentence = (t: Translate, actor: string, from: string, to: string): string => {
  if (from === '') return t('audit.action.project.fieldAdded', { actor, name: to });
  if (to === '') return t('audit.action.project.fieldDeleted', { actor, name: from });
  return t('audit.action.project.fields_changed', { actor, from, to });
};

const optionSentence = (t: Translate, actor: string, from: string, to: string): string => {
  if (from === '') return t('audit.action.project.fieldOptionAdded', { actor, name: to });
  if (to === '') return t('audit.action.project.fieldOptionDeleted', { actor, name: from });
  return t('audit.action.project.fieldOptionRenamed', { actor, from, to });
};

/** The same name before and after is a change of what the template holds. */
const templateSentence = (t: Translate, actor: string, from: string, to: string): string => {
  if (from === '') return t('audit.action.project.itemTemplateAdded', { actor, name: to });
  if (to === '') return t('audit.action.project.itemTemplateDeleted', { actor, name: from });
  return from === to
    ? t('audit.action.project.itemTemplateEdited', { actor, name: to })
    : t('audit.action.project.item_templates_changed', { actor, from, to });
};

/** One sentence for each act, and for one a later release may add, that something changed. */
const repeatSentence = (t: Translate, actor: string, act: string): string => {
  switch (act) {
    case 'made':
      return t('audit.action.project.itemRepeatAdded', { actor });
    case 'paused':
      return t('audit.action.project.itemRepeatPaused', { actor });
    case 'resumed':
      return t('audit.action.project.itemRepeatResumed', { actor });
    case 'deleted':
      return t('audit.action.project.itemRepeatDeleted', { actor });
    default:
      return t('audit.action.project.item_repeats_changed', { actor });
  }
};

export const projectPartSentence = (
  t: Translate,
  action: ProjectPartAction,
  actor: string,
  metadata: Readonly<Record<string, string>>,
): string => {
  const from = metadata['from'] ?? '';
  const to = metadata['to'] ?? '';
  switch (action) {
    case 'project.labels_changed':
      return labelSentence(t, actor, from, to);
    case 'project.fields_changed':
      // An option names its own id beside its field's.
      return (metadata['option'] ?? '') === ''
        ? fieldSentence(t, actor, from, to)
        : optionSentence(t, actor, from, to);
    case 'project.item_templates_changed':
      return templateSentence(t, actor, from, to);
    case 'project.item_repeats_changed':
      return repeatSentence(t, actor, metadata['act'] ?? '');
  }
};
