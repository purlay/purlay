/**
 * What is said of a view just made. Where the answer to an earlier press was lost, the view is what that one asked for, which is
 * said, and above all who sees it: chosen otherwise since, it is not what the person has in front of them.
 */
import type { SavedViewReceived } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import type { NewViewAsk } from './new-view';

export const madeViewWords = (
  t: Translate,
  ask: Pick<NewViewAsk, 'name' | 'kind' | 'visibility'>,
  made: Pick<SavedViewReceived, 'name' | 'kind' | 'visibility'>,
): { readonly message: string; readonly detail?: string } =>
  made.name === ask.name && made.kind === ask.kind && made.visibility === ask.visibility
    ? { message: t('projects.views.created', { name: made.name }) }
    : {
        message: t('projects.views.madeEarlier', { name: made.name }),
        detail: t(
          made.visibility === 'shared'
            ? 'projects.views.madeEarlierShared'
            : 'projects.views.madeEarlierMine',
        ),
      };
