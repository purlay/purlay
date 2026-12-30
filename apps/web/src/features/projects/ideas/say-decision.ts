/**
 * A decision's notice in Fikirler, where the person is when it is answered (#2270): the Projects toast while one of this
 * workspace is drawn, else the shell's. There a notice with no action of its own leads with the idea and gives a way to it, a
 * failure is worded as the shell words one, its cause after what failed, and from another workspace it names its own (#2367).
 */
import { useCallback } from 'react';
import { ideaKey, type Idea } from '@purlay/types';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { ideaPath } from '../../../router/project-addresses';
import { useLocationNow, useRoute } from '../../../router/router-provider';
import { useToast } from '../../../ui/toast';
import { useWorkspace } from '../../shell/workspace';
import type { TakeBack } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { ACTION_TOAST_MS, requestDetail, useWorkToast, workToastDrawn } from '../parts/work-toast';

/** An act the server refused because it knew of no session: over, or for this request alone. */
export const isRefusedSignIn = (failure: unknown): boolean =>
  isApiError(failure) && failure.status === 401;

interface DecisionNotice {
  readonly message: string;
  readonly glyph?: 'check' | 'info';
  readonly failure?: unknown;
  readonly undo?: TakeBack;
  readonly tag?: string;
}

export const useSayOfDecision = (): ((idea: Idea, notice: DecisionNotice) => void) => {
  const { t } = useI18n();
  const { slug, name } = useWorkspace().workspace;
  const toast = useWorkToast();
  const undoable = useUndoable();
  const { show: showInShell, dismiss } = useToast();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const locationNow = useLocationNow();
  return useCallback(
    (idea, notice) => {
      const { failure, glyph, undo, ...said } = notice;
      const { params } = locationNow().match;
      const away = 'slug' in params && params.slug !== slug;
      if (!away && workToastDrawn()) {
        const words = {
          ...said,
          ...(glyph === undefined ? {} : { glyph }),
          ...(failure === undefined
            ? {}
            : { tone: 'error' as const, ...requestDetail(t, failure) }),
        };
        if (undo === undefined) toast.show(words);
        else undoable.show(words, undo);
        return;
      }
      const key = ideaKey(idea.number);
      // The key takes it back too, once the person is on a Projects screen again: it is still their last change.
      const press =
        undo === undefined
          ? undefined
          : undoable.keep(said.message, undo, () => {
              dismiss(id);
            });
      const id = showInShell({
        ...(away ? { title: `${name} · ${key}` } : {}),
        ...(press === undefined
          ? {
              ...(away ? {} : { title: key }),
              actionLabel: t('projects.ideas.capture.open'),
              onAction: (): void => {
                navigate(`/w/${slug}/${ideaPath(idea.id)}`);
              },
            }
          : {
              actionLabel: t('common.undo'),
              onAction: press,
            }),
        ...said,
        // Said of a refusal by a 401 only while the session holds: its cause, that the session ended, would not be true.
        ...(failure === undefined || isRefusedSignIn(failure)
          ? {}
          : { message: `${said.message}. ${describe(failure)}` }),
        durationMs: ACTION_TOAST_MS,
      });
    },
    [toast, undoable, showInShell, dismiss, navigate, locationNow, slug, name, t, describe],
  );
};
