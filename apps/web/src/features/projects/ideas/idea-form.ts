/**
 * What the capture dialog writes (`idea-capture.tsx`), and what a save of it does: a new idea, begun until it is saved
 * (`use-begun-draft.ts`), or one already saved, edited over what is saved now (`use-begun-form.ts`). Either is lost only when the
 * person asks (#2483).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ideaKey, type Idea } from '@purlay/types';
import { useContext } from 'react';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { begunForm, useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { useWorkToast } from '../parts/work-toast';
import { useIdeaActions } from './ideas-actions';
import { useIdeasApi } from './ideas-api';
import {
  captureDraftOf,
  captureRequest,
  EMPTY_DRAFT,
  updateRequest,
  type CaptureDraft,
} from './ideas-model';

/** What is said once a new idea is saved: its words and its Open. */
export interface SavedNotice {
  readonly message: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
}

export interface IdeaForm {
  readonly draft: CaptureDraft;
  readonly back: boolean;
  /** What somebody else saved meanwhile under the person's change, as the dialog calls it. */
  readonly meanwhile: readonly string[];
  readonly change: (patch: Partial<CaptureDraft>) => void;
  readonly clear: () => void;
  /** Saves what the form holds, which has no problem; `stay` where the dialog is for the next one. Rejects where it was not. */
  readonly save: (stay: boolean) => Promise<void>;
  /** Why a save was not taken, in words. */
  readonly why: (failure: unknown) => string;
}

const FIELDS = ['kind', 'title', 'note', 'severity', 'environment', 'steps'] as const;

const NEW_IDEA = begunDraft<CaptureDraft>({ keeps: FIELDS, choices: ['kind'] });

export const useNewIdea = (
  onOpen: (idea: Idea) => void,
  announce: ((notice: SavedNotice) => void) | undefined,
): IdeaForm => {
  const { t } = useI18n();
  const phone = usePhone(useContext(NarrowPortContext));
  const actions = useIdeaActions();
  const toast = useWorkToast();
  const begun = useBegunDraft(NEW_IDEA, {
    userId: useSession().user.id,
    about: useWorkspace().workspace.id,
    empty: EMPTY_DRAFT,
  });
  return {
    ...begun,
    meanwhile: [],
    save: async (stay): Promise<void> => {
      const making = begun.press();
      const request = captureRequest(making.draft, making.id, phone ? 'phone' : 'web');
      if (request === null) return;
      const idea = await actions.capture(request);
      making.made({ next: stay });
      const notice: SavedNotice = {
        message: t('projects.ideas.capture.saved', { key: ideaKey(idea.number) }),
        actionLabel: t('projects.ideas.capture.open'),
        onAction: () => {
          onOpen(idea);
        },
      };
      if (announce === undefined) toast.show({ ...notice, glyph: 'check' });
      else announce(notice);
    },
    why: () => t('projects.ideas.capture.failed'),
  };
};

const EDIT_IDEA = begunForm<CaptureDraft>(FIELDS);

/** Nothing was sent: somebody else changed what the person did, which the form says first. */
class ChangedMeanwhile extends Error {}

export interface EditedIdeaForm extends IdeaForm {
  /** Whether it holds a change that is not saved. */
  readonly changed: boolean;
  /** Cancelled: the change is let go. */
  readonly done: () => void;
}

export const useEditedIdea = (opened: Idea, onSaved: (idea: Idea) => void): EditedIdeaForm => {
  const { t } = useI18n();
  const api = useIdeasApi();
  const client = useQueryClient();
  const actions = useIdeaActions();
  const workspaceId = useWorkspace().workspace.id;
  const queryKey = keys.idea(workspaceId, opened.id);
  // Nothing tells this page of somebody else's save: it is read as the form opens, and again before anything is sent.
  const saved =
    useQuery({
      queryKey,
      queryFn: ({ signal }) => api.idea(workspaceId, opened.id, signal),
      refetchOnMount: 'always',
    }).data?.idea ?? opened;
  const begun = useBegunForm(EDIT_IDEA, {
    userId: useSession().user.id,
    about: opened.id,
    now: captureDraftOf(saved),
  });
  const key = ideaKey(opened.number);
  return {
    draft: begun.values,
    back: begun.back,
    meanwhile: begun.meanwhile.map((field) =>
      t(field === 'kind' ? 'projects.ideas.capture.kind' : `projects.ideas.capture.field.${field}`),
    ),
    changed: Object.keys(begun.changes).length > 0,
    change: begun.change,
    clear: (): void => {
      begun.clear();
    },
    done: begun.done,
    save: async (): Promise<void> => {
      if (Object.keys(begun.changes).length === 0) return;
      const against = begun.press();
      const answer = await api.idea(workspaceId, opened.id);
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, answer);
      const now = captureDraftOf(answer.idea);
      const sending = against(now);
      if (sending.unsaid.length > 0) throw new ChangedMeanwhile();
      const changed = FIELDS.filter((field) => field in sending.changes);
      const request = updateRequest({ ...now, ...sending.changes }, answer.idea, changed);
      if (request === null) throw new Error('what is saved now cannot be sent back');
      const idea = changed.length === 0 ? answer.idea : await actions.update(answer.idea, request);
      sending.saved(FIELDS, captureDraftOf(idea));
      onSaved(idea);
    },
    why: (failure): string => {
      if (failure instanceof ChangedMeanwhile) return t('projects.edit.changedMeanwhile');
      const code = isApiError(failure) ? failure.code : null;
      if (code === 'IDEA_DECIDERS_ONLY') return t('projects.ideas.capture.editRefused', { key });
      if (code === 'IDEA_NOT_FOUND') return t('projects.ideas.capture.editGone', { key });
      return t('projects.ideas.capture.editFailed');
    },
  };
};
