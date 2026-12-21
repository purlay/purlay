/**
 * Who is told what of an idea (D-450 §14), through the core's inbox in the change's own transaction: `idea_decided` to its
 * author, its voters and its followers when it is decided or its decision changes; `idea_returned` to its author when it comes
 * back from Sonra, on its day (the worker, said by the one who gave the Sonra, a reminder even to them) or by "reconsider
 * now"; `idea_shipped` to its author, voters and followers the first time its work ships (the fact's consumer, said by the one
 * who made the idea's work), so an inbox names a person and not a deleted user. The one acting is otherwise never told (the
 * sink's rule), and only a full member who still reaches projects is: a guest never sees Fikirler, so a guest is told nothing.
 *
 * A notice is not taken back: a decision undone from its toast leaves the `idea_decided` it sent, and the idea it opens shows
 * the decision as it is now.
 */
import type { WrittenNotice, NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceSeam } from '../../../platform/ports/module-seams';
import { membershipReachesModule, type WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';

const PROJECTS_MODULE = 'projects';

/** What every notice of an idea names: the idea, which its line opens. */
const subjectOf = (ideaId: string): { readonly type: 'idea'; readonly id: string } => ({
  type: 'idea',
  id: ideaId,
});

/** Of `userIds`, the full members of the workspace who reach projects now, each once. */
const whoMayReadIdeas = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userIds: readonly string[],
): Promise<readonly string[]> => {
  const wanted = [...new Set(userIds)];
  if (wanted.length === 0) return [];
  const reached = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('workspace_members.user_id')
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.user_id', 'in', wanted)
    .where('workspace_members.access_kind', '=', 'member')
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule(PROJECTS_MODULE))
    .execute();
  const ids = new Set(reached.map((row) => row.user_id));
  return wanted.filter((id) => ids.has(id));
};

/** The idea's author, voters and followers: everyone `idea_decided` is owed to, before the actor and the guests are left out. */
const peopleOf = async (
  transaction: ProjectsTx,
  idea: { readonly id: string; readonly author_id: string | null },
): Promise<readonly string[]> => {
  const marked = await transaction
    .selectFrom('idea_votes')
    .select('user_id')
    .where('idea_id', '=', idea.id)
    .union((eb) => eb.selectFrom('idea_followers').select('user_id').where('idea_id', '=', idea.id))
    .execute();
  return [
    ...(idea.author_id === null ? [] : [idea.author_id]),
    ...marked.map((row) => row.user_id),
  ];
};

/** `idea_decided` to the idea's author, voters and followers but the decider: the decision is `params.decision`. */
export const tellDecided = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  idea: { readonly id: string; readonly title: string; readonly author_id: string | null },
  decision: string,
): Promise<readonly WrittenNotice[]> => {
  const recipients = await whoMayReadIdeas(
    transaction,
    context.workspaceId,
    (await peopleOf(transaction, idea)).filter((userId) => userId !== context.userId),
  );
  if (recipients.length === 0) return [];
  return await inbox.notifyMany(
    transaction,
    context,
    recipients.map((recipientId) => ({
      kind: 'idea_decided',
      recipientId,
      subject: subjectOf(idea.id),
      params: { title: idea.title, decision },
    })),
  );
};

/** The author of an idea back from Sonra, when they may still read it; `null` when nobody is owed `idea_returned`. */
const authorToTell = async (
  transaction: ProjectsTx,
  workspaceId: string,
  idea: { readonly author_id: string | null },
): Promise<string | null> => {
  if (idea.author_id === null) return null;
  const [author] = await whoMayReadIdeas(transaction, workspaceId, [idea.author_id]);
  return author ?? null;
};

/** `idea_returned` to the author of an idea brought back by "reconsider now", unless they brought it back themselves. */
export const tellReturned = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  idea: { readonly id: string; readonly title: string; readonly author_id: string | null },
): Promise<readonly WrittenNotice[]> => {
  const author = await authorToTell(transaction, context.workspaceId, idea);
  if (author === null || author === context.userId) return [];
  const written = await inbox.notify(transaction, context, {
    kind: 'idea_returned',
    recipientId: author,
    subject: subjectOf(idea.id),
    params: { title: idea.title },
  });
  return written === undefined ? [] : [written];
};

/**
 * `idea_shipped` to the author, voters and followers of an idea whose work has shipped: the fact's consumer's, said by
 * `converter`, who made the idea's work and is not told (no actor when they are gone). Who may still read ideas is one read; the
 * seam writes a notice at a time.
 */
export const tellShipped = async (
  transaction: ProjectsTx,
  seam: WorkspaceSeam,
  workspaceId: string,
  idea: { readonly id: string; readonly title: string; readonly author_id: string | null },
  converter: string | null,
): Promise<void> => {
  const recipients = await whoMayReadIdeas(
    transaction,
    workspaceId,
    await peopleOf(transaction, idea),
  );
  for (const recipientId of recipients)
    await seam.notify({
      kind: 'idea_shipped',
      recipientId,
      subject: subjectOf(idea.id),
      params: { title: idea.title },
      actorId: converter,
    });
};

/** `params.reminder` of an `idea_returned` whose author gave the Sonra themselves: the web says it as their own. */
const OWN_REMINDER = 'own';

/**
 * `idea_returned` to the authors of the ideas Sonra's day brought back: the worker's, each said by the one who gave it its Sonra
 * (`decided_by`, no actor when they are gone). It is a reminder, so an author who gave their own Sonra is told too. Who may
 * still read ideas is one read for all of them; the seam writes a notice at a time.
 */
export const tellReturnedOnTheirDay = async (
  transaction: ProjectsTx,
  seam: WorkspaceSeam,
  workspaceId: string,
  ideas: readonly {
    readonly id: string;
    readonly title: string;
    readonly author_id: string | null;
    readonly decided_by: string | null;
  }[],
): Promise<void> => {
  const reached = new Set(
    await whoMayReadIdeas(
      transaction,
      workspaceId,
      ideas.flatMap((idea) => (idea.author_id === null ? [] : [idea.author_id])),
    ),
  );
  for (const idea of ideas) {
    if (idea.author_id === null || !reached.has(idea.author_id)) continue;
    await seam.notify({
      kind: 'idea_returned',
      recipientId: idea.author_id,
      subject: subjectOf(idea.id),
      // An author who gave their own Sonra is reminded of it in words of their own.
      params:
        idea.author_id === idea.decided_by
          ? { title: idea.title, reminder: OWN_REMINDER }
          : { title: idea.title },
      actorId: idea.decided_by,
      remindsActor: true,
    });
  }
};
