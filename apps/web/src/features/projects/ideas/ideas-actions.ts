/**
 * What a person does to an idea in Fikirler (D-450), each over the server's answer: the idea it answers is put in every list
 * and in the open panel at once (`putIdea`), and what moves an idea between groups or tabs reads the lists again. A decision
 * says itself in a toast with its Undo (12 s, inside the server's 60 s window); a decision sent over one the client did not see
 * reads the idea again and says so, never deciding over somebody else's. A failure is said in words of Fikirler's own.
 */
import { useQueryClient } from '@tanstack/react-query';
import {
  ideaKey,
  type AddIdeaNoteRequest,
  type CaptureIdeaRequest,
  type DecideIdeaRequest,
  type Idea,
  type IdeaNote,
  type ScoreIdeaRequest,
  type UpdateIdeaRequest,
} from '@purlay/types';
import { useCallback, useMemo } from 'react';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { isPersonHere } from '../../../data/person-here';
import { useI18n } from '../../../i18n/i18n-provider';
import { ideaPath } from '../../../router/project-addresses';
import { useLocationNow, useRoute } from '../../../router/router-provider';
import { whilePersonHere } from '../../../lib/page-person';
import { useAnnounce } from '../../../ui/announcer';
import { useToast } from '../../../ui/toast';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { ACTION_TOAST_MS, requestDetail, useWorkToast, workToastDrawn } from '../parts/work-toast';
import { scoreWords } from './idea-marks';
import { useIdeasApi } from './ideas-api';
import { decisionOf, scoreValueOf } from './ideas-model';
import { putIdea } from './ideas-queries';

export interface IdeaActions {
  readonly capture: (input: CaptureIdeaRequest) => Promise<Idea>;
  /** Düzenle: the idea as the server answers it, put in every list; a refusal is the caller's to say. */
  readonly update: (idea: Idea, input: UpdateIdeaRequest) => Promise<Idea>;
  /** Decides, says it with its Undo, and answers whether it was saved; `onUndone` runs when its Undo has put it back. */
  readonly decide: (
    idea: Idea,
    request: DecideIdeaRequest,
    onUndone?: (idea: Idea) => void,
  ) => Promise<boolean>;
  readonly reconsider: (idea: Idea) => Promise<void>;
  /** Whether the server kept it: a step it refused is put back. */
  readonly score: (idea: Idea, request: ScoreIdeaRequest) => Promise<boolean>;
  readonly vote: (idea: Idea) => Promise<void>;
  readonly follow: (idea: Idea) => Promise<void>;
  readonly seen: (ideaId: string) => void;
  /** The note under the id its writer's draft holds, so a try again after a lost answer is the same note. */
  readonly addNote: (idea: Idea, note: AddIdeaNoteRequest) => Promise<IdeaNote | null>;
}

/** An act the server refused because it knew of no session: over, or for this request alone. */
const isRefusedSignIn = (failure: unknown): boolean =>
  isApiError(failure) && failure.status === 401;

export const useIdeaActions = (): IdeaActions => {
  const api = useIdeasApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t, locale } = useI18n();
  const toast = useWorkToast();
  const { show: showInShell } = useToast();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const locationNow = useLocationNow();
  const userId = useSession().user.id;
  const workspaceId = workspace.id;
  const { slug, name } = workspace;

  /**
   * Whether a refusal is the end of the session. The identity is read again, as after every act refused this way: refused too,
   * nothing is said of what was asked, and the sign-in screen takes over and says so. While the session holds, the act was
   * refused this once, and is said as any other that was not saved (#2400).
   */
  const endedSession = useCallback(
    async (failure: unknown): Promise<boolean> => {
      if (!isRefusedSignIn(failure)) return false;
      // Read also where no screen is showing it: the answer decides what is said.
      await client.invalidateQueries({ queryKey: keys.me, refetchType: 'all' });
      return !isPersonHere(client, userId);
    },
    [client, userId],
  );
  /** For what the caller says the failure of: the session's end is seen to first. */
  const refused = useCallback(
    (failure: unknown): never => {
      void endedSession(failure);
      throw failure;
    },
    [endedSession],
  );

  const announce = useAnnounce();

  /**
   * A decision's notice, where the person is when it is answered (#2270): the Projects toast while one of this workspace is
   * drawn, else the shell's. There a notice with no action of its own leads with the idea and gives a way to it, a failure is
   * worded as the shell words one, its cause after what failed, and from another workspace it names its own (#2367).
   */
  const sayOfDecision = useCallback(
    (
      idea: Idea,
      notice: {
        readonly message: string;
        readonly glyph?: 'check' | 'info';
        readonly failure?: unknown;
        readonly actionLabel?: string;
        readonly onAction?: () => void;
        readonly tag?: string;
      },
    ): void => {
      const { failure, glyph, ...said } = notice;
      const { params } = locationNow().match;
      const away = 'slug' in params && params.slug !== slug;
      if (!away && workToastDrawn()) {
        toast.show({
          ...said,
          ...(glyph === undefined ? {} : { glyph }),
          ...(failure === undefined ? {} : { tone: 'error', ...requestDetail(t, failure) }),
        });
        return;
      }
      const key = ideaKey(idea.number);
      showInShell({
        ...(away ? { title: `${name} · ${key}` } : {}),
        ...(said.actionLabel === undefined
          ? {
              ...(away ? {} : { title: key }),
              actionLabel: t('projects.ideas.capture.open'),
              onAction: (): void => {
                navigate(`/w/${slug}/${ideaPath(idea.id)}`);
              },
            }
          : {}),
        ...said,
        // Said of a refusal by a 401 only while the session holds: its cause, that the session ended, would not be true.
        ...(failure === undefined || isRefusedSignIn(failure)
          ? {}
          : { message: `${said.message}. ${describe(failure)}` }),
        durationMs: ACTION_TOAST_MS,
      });
    },
    [toast, showInShell, navigate, locationNow, slug, name, t, describe],
  );

  const readAgain = useCallback(
    () => client.invalidateQueries({ queryKey: keys.ideas(workspaceId) }),
    [client, workspaceId],
  );
  const readListsAgain = useCallback(
    () => client.invalidateQueries({ queryKey: [...keys.ideas(workspaceId), 'list'] }),
    [client, workspaceId],
  );
  const failed = useCallback(
    async (message: string, failure: unknown): Promise<void> => {
      if (await endedSession(failure)) return;
      toast.show({ message, tone: 'error', ...requestDetail(t, failure) });
    },
    [toast, t, endedSession],
  );

  const undo = useCallback(
    async (idea: Idea, eventId: string, onUndone?: (idea: Idea) => void): Promise<void> => {
      const stillHere = whilePersonHere();
      try {
        const back = await api.undoIdea(workspaceId, idea.id, eventId);
        if (!stillHere()) return;
        putIdea(client, workspaceId, back);
        void readAgain();
        announce('polite', t('projects.ideas.toast.undone'));
        onUndone?.(back);
      } catch (failure) {
        if (!stillHere() || (await endedSession(failure)) || !stillHere()) return;
        // Refused this once while the session holds: it was not undone, and it still can be. Over, the sign-in screen says so.
        const said = isRefusedSignIn(failure) ? 'undoRefused' : 'undoFailed';
        sayOfDecision(idea, { message: t(`projects.ideas.toast.${said}`), failure });
        void readAgain();
      }
    },
    [api, client, workspaceId, readAgain, t, sayOfDecision, endedSession, announce],
  );

  return useMemo<IdeaActions>(
    () => ({
      capture: async (input): Promise<Idea> => {
        const idea = await api.captureIdea(workspaceId, input).catch(refused);
        void readAgain();
        return idea;
      },
      update: async (idea, input): Promise<Idea> => {
        const updated = await api.updateIdea(workspaceId, idea.id, input).catch(refused);
        putIdea(client, workspaceId, updated);
        void readAgain();
        return updated;
      },
      decide: async (idea, request, onUndone): Promise<boolean> => {
        const stillHere = whilePersonHere();
        try {
          const change = await api.decideIdea(workspaceId, idea.id, request);
          if (!stillHere()) return true;
          putIdea(client, workspaceId, change.idea);
          void readAgain();
          sayOfDecision(idea, {
            message: t('projects.ideas.toast.decided', {
              key: ideaKey(idea.number),
              decision: t(`projects.ideas.decision.${request.value}`),
            }),
            glyph: 'check',
            actionLabel: t('projects.ideas.toast.undo'),
            onAction: () => {
              void undo(change.idea, change.eventId, onUndone);
            },
            tag: `idea-decision-${idea.id}`,
          });
          return true;
        } catch (failure) {
          if (!stillHere() || (await endedSession(failure)) || !stillHere()) return false;
          if (isApiError(failure) && failure.code === 'IDEA_DECISION_CHANGED') {
            // Decided meanwhile: that decision is read and shown, and this one is not sent over it. Whose it is is read too:
            // a person who sent twice is not told of somebody else.
            void readAgain();
            const own = await api.idea(workspaceId, idea.id).then(
              (held) => decisionOf(held.idea)?.decidedBy === userId,
              () => false,
            );
            if (!stillHere()) return false;
            sayOfDecision(idea, {
              message: t(
                own
                  ? 'projects.ideas.toast.alreadyDecided'
                  : 'projects.ideas.toast.changedMeanwhile',
              ),
              glyph: 'info',
            });
            return false;
          }
          sayOfDecision(idea, {
            message:
              isApiError(failure) && failure.code === 'IDEA_DECIDERS_ONLY'
                ? t('projects.ideas.toast.decidersOnly')
                : t('projects.ideas.toast.decideFailed'),
            failure,
          });
          return false;
        }
      },
      reconsider: async (idea): Promise<void> => {
        try {
          const change = await api.reconsiderIdea(workspaceId, idea.id);
          putIdea(client, workspaceId, change.idea);
          void readAgain();
          toast.show({
            message: t('projects.ideas.toast.reconsidered', { key: ideaKey(idea.number) }),
            glyph: 'check',
            actionLabel: t('projects.ideas.toast.undo'),
            onAction: () => {
              void undo(change.idea, change.eventId);
            },
            tag: `idea-decision-${idea.id}`,
          });
        } catch (failure) {
          void readAgain();
          await failed(t('projects.ideas.toast.decideFailed'), failure);
        }
      },
      score: async (idea, request): Promise<boolean> => {
        try {
          const scored = await api.scoreIdea(workspaceId, idea.id, request);
          putIdea(client, workspaceId, scored);
          // Said, as a digit on a row saves it out of sight (WCAG 4.1.3).
          const value = scoreValueOf(scored);
          if (value !== null)
            announce(
              'polite',
              t('projects.ideas.scored', {
                key: ideaKey(idea.number),
                score: scoreWords(value, locale),
              }),
            );
          // A score moves a new idea to Değerlendiriliyor and changes the order by score.
          void readListsAgain();
          return true;
        } catch (failure) {
          await failed(t('projects.ideas.toast.scoreFailed'), failure);
          return false;
        }
      },
      vote: async (idea): Promise<void> => {
        const voted = !idea.voted;
        // Shown at once, put back if the server refuses: a vote is one tap.
        putIdea(client, workspaceId, {
          ...idea,
          voted,
          voteCount: idea.voteCount + (voted ? 1 : -1),
        });
        try {
          if (voted) await api.voteIdea(workspaceId, idea.id);
          else await api.unvoteIdea(workspaceId, idea.id);
        } catch (failure) {
          putIdea(client, workspaceId, idea);
          await failed(t('projects.ideas.toast.voteFailed'), failure);
        }
      },
      follow: async (idea): Promise<void> => {
        const following = !idea.following;
        putIdea(client, workspaceId, { ...idea, following });
        try {
          if (following) await api.followIdea(workspaceId, idea.id);
          else await api.unfollowIdea(workspaceId, idea.id);
        } catch (failure) {
          putIdea(client, workspaceId, idea);
          await failed(t('projects.ideas.toast.followFailed'), failure);
        }
      },
      seen: (ideaId): void => {
        // Opened, it leaves the rail's count; a failure leaves the count as it was, and says nothing.
        api.markIdeaSeen(workspaceId, ideaId).then(
          () => client.invalidateQueries({ queryKey: keys.ideaSummary(workspaceId) }),
          () => undefined,
        );
      },
      addNote: async (idea, request): Promise<IdeaNote | null> => {
        try {
          const note = await api.addIdeaNote(workspaceId, idea.id, request);
          // A note moves a new idea to Değerlendiriliyor, and counts on its row.
          void readAgain();
          return note;
        } catch (failure) {
          await failed(t('projects.ideas.toast.noteFailed'), failure);
          return null;
        }
      },
    }),
    [
      api,
      client,
      workspaceId,
      readAgain,
      readListsAgain,
      toast,
      t,
      locale,
      failed,
      undo,
      sayOfDecision,
      userId,
      endedSession,
      refused,
      announce,
    ],
  );
};
