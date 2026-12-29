/** What may be a template's name (D-516), said before it is sent, and a first name out of an item's title. */
import { ITEM_TEMPLATE_NAME_MAX, savedViewName, savedViewNameKey } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { characters } from '../work-item-text';

/** An item's title as a template's first name: as much of it as a name holds. */
export const nameFromTitle = (title: string): string =>
  Array.from(savedViewName(title)).slice(0, ITEM_TEMPLATE_NAME_MAX).join('').trim();

/** `others` are the project's other templates, as last read: a name one of them has is said here, and by the server if it came since. */
export const nameReason = (
  t: Translate,
  typed: string,
  others: readonly { readonly name: string }[],
): string | null => {
  const name = savedViewName(typed);
  if (name === '') return t('projects.itemTemplates.nameEmpty');
  if (characters(name) > ITEM_TEMPLATE_NAME_MAX)
    return t('projects.itemTemplates.nameTooLong', { max: ITEM_TEMPLATE_NAME_MAX });
  const key = savedViewNameKey(name);
  return others.some((other) => savedViewNameKey(other.name) === key)
    ? t('projects.itemTemplates.nameTaken')
    : null;
};
