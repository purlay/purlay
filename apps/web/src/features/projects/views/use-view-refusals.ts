/**
 * Why a saved view is refused, in words: a write the server turned down, a name that cannot stand beside the others, and a
 * view over its bound.
 */
import { useCallback, useRef } from 'react';
import {
  PERSONAL_VIEWS_PER_PERSON_MAX,
  SHARED_VIEWS_PER_PROJECT_MAX,
  isStandardViewName,
  savedViewNameKey,
  type SavedViewVisibility,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure } from '../projects-api';
import type { BarView } from './saved-views';
import type { ShippedViewKind } from './shipped-views';

/** Why a view over the bound is refused: a List's columns crowded out, or another view's filter alone, as it keeps no columns. */
export const tooBigWords = (
  kind: ShippedViewKind,
): 'projects.views.tooBig' | 'projects.views.tooBigBoard' =>
  kind === 'list' ? 'projects.views.tooBig' : 'projects.views.tooBigBoard';

export interface ViewRefusals {
  /** Says a failed write; `into` is the part a write that adds a view adds it to, whose limit a full part names. */
  readonly failed: (failure: unknown, into?: SavedViewVisibility) => void;
  /** Why a name is refused among the views it would sit beside, or null. */
  readonly nameProblem: (
    name: string,
    visibility: SavedViewVisibility,
    except: string | null,
  ) => string | null;
}

export const useViewRefusals = (views: readonly BarView[]): ViewRefusals => {
  const { t } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();

  // Failures already said: a delete's refusal reaches both its toast's end and the write it held up, and is said once.
  const saidFailures = useRef(new WeakSet<object>());
  const failed = useCallback(
    (failure: unknown, into?: SavedViewVisibility): void => {
      if (typeof failure === 'object' && failure !== null) {
        if (saidFailures.current.has(failure)) return;
        saidFailures.current.add(failure);
      }
      const code = codeOf(failure);
      const message =
        code === 'SAVED_VIEWS_LIMIT' && into === 'shared'
          ? t('projects.views.limitShared', { max: SHARED_VIEWS_PER_PROJECT_MAX })
          : code === 'SAVED_VIEWS_LIMIT' && into === 'personal'
            ? t('projects.views.limitPersonal', { max: PERSONAL_VIEWS_PER_PERSON_MAX })
            : code === 'SAVED_VIEW_CHANGED'
              ? t('projects.views.changed')
              : code === 'SAVED_VIEW_NOT_FOUND'
                ? t('projects.views.gone')
                : describe(failure);
      show({ tone: 'error', message });
    },
    [t, describe, show],
  );

  const nameProblem = useCallback(
    (name: string, visibility: SavedViewVisibility, except: string | null): string | null => {
      const trimmed = name.trim();
      if (trimmed === '') return t('projects.views.nameRequired');
      if (isStandardViewName(trimmed)) return t('projects.views.nameStandard');
      const key = savedViewNameKey(trimmed);
      const taken = views.some(
        (view) =>
          view.id !== except &&
          view.visibility === visibility &&
          (visibility === 'shared' || view.createdBy === user.id) &&
          savedViewNameKey(view.name) === key,
      );
      if (!taken) return null;
      return t(
        visibility === 'shared' ? 'projects.views.nameTakenShared' : 'projects.views.nameTaken',
      );
    },
    [t, views, user.id],
  );

  return { failed, nameProblem };
};
