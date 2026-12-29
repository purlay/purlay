/**
 * Fikre dönüştür (D-450 §11.5, D-460): a chat message's More menu item, the projects module's own chunk, loaded when a
 * message's bar is shown. Two taps and nothing to type: the idea is saved at once through chat's door, its title the message's
 * first sentence (`message-title`), and the shell's toast says so with Düzenle (the same idea in the capture dialog, saved over
 * it) and Geri al (the idea goes); under the message a note says it for this person (`message-notes`).
 *
 * One message is one idea. The menu asks, as it opens, which idea the message became, and offers "Fikri aç: F-59" for it;
 * a conversion that meets one made meanwhile, by anybody, opens that one instead and has nothing to undo. A conversion sent again
 * after a lost answer goes under the same id, so it is known for this person's own and not taken for somebody else's.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ideaKey, type Idea, type Message } from '@purlay/types';
import type { MessageActionItem } from '../../../modules/manifest';
import { useMemo } from 'react';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { eraseMessageNote, useMessageNote, writeMessageNote } from '../../../modules/message-notes';
import { closeModuleLayer, openModuleLayer } from '../../../modules/module-layer';
import { ideaPath } from '../../../router/project-addresses';
import { useRoute } from '../../../router/router-provider';
import { MenuItem } from '../../../ui/menu';
import { useToast, type UseToast } from '../../../ui/toast';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useIdeasApi } from './ideas-api';
import { newIdeaId } from './idea-id';
import type { IdeasApi } from '../../../data/endpoints/ideas';
import { useIdeaOfMessage } from './ideas-queries';
import { ideaTitleOfMessage } from './message-title';

/** Two choices and the words before them to read: longer than a toast of one. */
const SAVED_TOAST_MS = 10_000;

/**
 * The id a conversion goes under, by person and message, until the server has answered it: a second try after a lost answer
 * is the same capture, which the server answers with the idea it made (`200`, the same id), not somebody else's.
 */
const pending = new Map<string, string>();

/** The conversions on their way, by person and message, and the ideas being taken away: a second choice of either is the first. */
const asking = new Set<string>();
const removing = new Set<string>();

/** What a conversion and its toast's choices work with: the person, the workspace and the page's own parts. */
interface Context {
  readonly api: IdeasApi;
  readonly client: QueryClient;
  readonly toast: UseToast;
  readonly t: Translate;
  readonly describe: (failure: unknown) => string;
  readonly meId: string;
  readonly workspaceId: string;
  readonly open: (idea: Idea) => void;
  readonly refocus: () => void;
}

/** The message's answer as it is now, and the ideas' family read again (as `ideas-actions` reads it): an idea came or went. */
const readAgain = (context: Context, messageId: string, idea: Idea | null): void => {
  context.client.setQueryData(keys.ideaOfMessage(context.workspaceId, messageId), idea);
  void context.client.invalidateQueries({ queryKey: keys.ideas(context.workspaceId) });
};

/** Says that a message became an idea, with Düzenle and Geri al. */
const sayConverted = (context: Context, messageId: string, idea: Idea): void => {
  context.toast.show({
    message: context.t('projects.ideas.fromMessage.saved', { key: ideaKey(idea.number) }),
    firstActionLabel: context.t('projects.ideas.fromMessage.edit'),
    onFirstAction: () => {
      void edit(context, messageId, idea);
    },
    actionLabel: context.t('projects.ideas.toast.undo'),
    onAction: () => {
      void undo(context, messageId, idea);
    },
    durationMs: SAVED_TOAST_MS,
  });
};

const edit = async (context: Context, messageId: string, idea: Idea): Promise<void> => {
  const { IdeaCapture } = await import('./idea-capture');
  openModuleLayer(
    context.meId,
    context.workspaceId,
    <IdeaCapture
      editing={idea}
      onClose={closeModuleLayer}
      returnFocus={context.refocus}
      // Its toast went as Düzenle was pressed, and nothing else opens the dialog: left by accident, it is offered again.
      onLeft={() => {
        sayConverted(context, messageId, idea);
      }}
      onSaved={(saved) => {
        context.client.setQueryData(keys.ideaOfMessage(context.workspaceId, messageId), saved);
        context.toast.show({
          message: context.t('projects.ideas.capture.updated', { key: ideaKey(saved.number) }),
        });
      }}
    />,
  );
};

/** A refusal is an answer: the next try is a new capture. A lost answer or the server's own failure may have saved it. */
const refused = (failure: unknown): boolean =>
  isApiError(failure) && failure.status >= 400 && failure.status < 500;

const undo = async (context: Context, messageId: string, idea: Idea): Promise<void> => {
  // The toast's button goes with the toast: the focus goes back to the message, whatever the answer.
  context.refocus();
  if (removing.has(idea.id)) return;
  removing.add(idea.id);
  const key = ideaKey(idea.number);
  try {
    await context.api.deleteIdea(context.workspaceId, idea.id);
  } catch (failure) {
    // Gone already is what was asked for.
    if (!(isApiError(failure) && failure.status === 404)) {
      if (isApiError(failure) && (failure.status === 403 || failure.status === 409)) {
        context.toast.show({ message: context.t('projects.ideas.fromMessage.kept', { key }) });
        return;
      }
      const words = `${context.t('projects.ideas.fromMessage.removeFailed', { key })} ${context.describe(failure)}`;
      // Taking an idea away twice is taking it away once: it may be asked again, unless it was refused.
      context.toast.show(
        refused(failure)
          ? { message: words }
          : {
              message: words,
              actionLabel: context.t('common.retry'),
              onAction: (): void => {
                void undo(context, messageId, idea);
              },
            },
      );
      return;
    }
  } finally {
    removing.delete(idea.id);
  }
  eraseMessageNote(context.meId, messageId);
  context.client.removeQueries({ queryKey: keys.idea(context.workspaceId, idea.id) });
  readAgain(context, messageId, null);
  context.toast.show({ message: context.t('projects.ideas.fromMessage.removed', { key }) });
};

const convert = async (context: Context, message: Message, title: string): Promise<void> => {
  const owner = `${context.meId}/${message.id}`;
  // A second choice while the first is on its way is the same conversion, told once.
  if (asking.has(owner)) return;
  const id = pending.get(owner) ?? newIdeaId();
  pending.set(owner, id);
  asking.add(owner);
  let idea: Idea;
  try {
    idea = await context.api.ideaFromMessage(message.id, { id, title });
  } catch (failure) {
    if (refused(failure)) pending.delete(owner);
    if (isApiError(failure) && failure.code === 'MESSAGE_NOT_FOUND') {
      context.toast.show({ message: context.t('projects.ideas.fromMessage.gone') });
      return;
    }
    const words = `${context.t('projects.ideas.fromMessage.failed')} ${context.describe(failure)}`;
    // A refusal would be refused again; anything else goes again under the same id, the same capture.
    context.toast.show(
      refused(failure)
        ? { message: words }
        : {
            message: words,
            actionLabel: context.t('common.retry'),
            onAction: (): void => {
              void convert(context, message, title);
            },
          },
    );
    return;
  } finally {
    asking.delete(owner);
  }
  pending.delete(owner);
  readAgain(context, message.id, idea);
  const key = ideaKey(idea.number);
  if (idea.id !== id) {
    // Somebody's before this one: theirs is opened, not undone from here.
    context.toast.show({
      message: context.t('projects.ideas.fromMessage.already', { key }),
      actionLabel: context.t('projects.ideas.capture.open'),
      onAction: () => {
        context.open(idea);
      },
    });
    return;
  }
  writeMessageNote(context.meId, message.id, {
    glyph: 'idea',
    words: (t) => t('projects.ideas.fromMessage.saved', { key }),
    path: ideaPath(idea.id),
  });
  sayConverted(context, message.id, idea);
};

const CaptureFromMessage = ({
  action,
  message,
  refocus,
}: React.ComponentProps<MessageActionItem>): React.JSX.Element | null => {
  const { t } = useI18n();
  const api = useIdeasApi();
  const client = useQueryClient();
  const toast = useToast();
  const describe = useDescribeFailure();
  const meId = useSession().user.id;
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const title = useMemo(() => ideaTitleOfMessage(message.content), [message.content]);
  // A message with no words to give a title (an attachment alone) is offered nothing, and nothing is asked.
  const known = useIdeaOfMessage(message.id, title !== '');
  // This person turned it into an idea on this page: the toast's Undo stays here, with no time to beat (WCAG 2.2.1).
  const mine = useMessageNote(meId, message.id) !== null;
  if (title === '') return null;
  const open = (idea: Idea): void => {
    navigate(`/w/${workspace.slug}/${ideaPath(idea.id)}`);
  };
  const idea = known.data ?? null;
  const context: Context = {
    api,
    client,
    toast,
    t,
    describe,
    meId,
    workspaceId: workspace.id,
    open,
    refocus,
  };
  return (
    <>
      <MenuItem
        glyph={action.glyph}
        {...(action.shortcut === undefined ? {} : { shortcut: action.shortcut, chosenByKey: true })}
        onSelect={() => {
          if (idea === null) void convert(context, message, title);
          else open(idea);
        }}
      >
        {idea === null
          ? t(action.label)
          : t('projects.ideas.fromMessage.open', { key: ideaKey(idea.number) })}
      </MenuItem>
      {idea !== null && mine && (
        <MenuItem
          glyph="delete"
          onSelect={() => {
            void undo(context, message.id, idea);
          }}
        >
          {t('projects.ideas.fromMessage.remove')}
        </MenuItem>
      )}
    </>
  );
};

export default CaptureFromMessage;
