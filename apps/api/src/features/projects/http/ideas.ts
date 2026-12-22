/**
 * Fikirler through HTTP (D-450): `/api/workspaces/:workspaceId/ideas` and what hangs off it.
 *
 * Every route, reads included, settles who asks before it reads anything sent: a session, then the membership (a stranger
 * `404 WORKSPACE_NOT_FOUND`), then that the member is no guest (`403 FORBIDDEN`). Only then are the body and the query read
 * against their contract, so a guest's answer never depends on what they sent. A decider's route (decision, reconsider, merge,
 * undo, convert) refuses a member who is not an owner or an admin there too, before the body; an edit and a delete are judged
 * on the idea held, its author's while it is new. Nothing here tells a socket: projects has no
 * frame, and a client reads again (`MODULES.md` §11).
 */
import {
  AddIdeaNoteRequest,
  CaptureIdeaFromDevice,
  CaptureIdeaRequest,
  ConvertIdeaRequest,
  DecideIdeaRequest,
  IdeaQuery,
  IdeaSimilarQuery,
  MergeIdeaRequest,
  ScoreIdeaRequest,
  UndoIdeaRequest,
  UpdateIdeaRequest,
  type Idea,
  type IdeaChange,
  type IdeaDetailAnswer,
  type IdeaPage,
  type IdeaSimilarAnswer,
  type IdeaSummary,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import type { WrittenNotice } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { idIn, requireProjectInUse } from '../write-rule';
import { withRoomToPlace } from './handlers';
import { captureIdea, type CapturedIdea } from '../ideas/ideas';
import { convertIdea, type ConvertAnswer } from '../ideas/idea-convert';
import { deleteIdea, editIdea } from '../ideas/idea-edit';
import { similarIdeas } from '../ideas/idea-similar';
import { markIdeaSeen, setIdeaMark, type IdeaMark } from '../ideas/idea-marks';
import { addIdeaNote, type WrittenNote } from '../ideas/idea-notes';
import { decideIdea, reconsiderIdea } from '../ideas/idea-decisions';
import { mergeIdea } from '../ideas/idea-merge';
import {
  ideaDetail,
  ideaOfMessage,
  ideaOfWorkItem,
  ideaPage,
  ideaSummary,
} from '../ideas/idea-read';
import { ideaNameOf, requireIdeaDecider, requireIdeasMember } from '../ideas/idea-row';
import { scoreIdea } from '../ideas/idea-score';
import { undoIdeaLine } from '../ideas/idea-undo';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** A read: a session, a full member, then the read in one transaction. */
const readIdeas = async <Answer>(
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  read: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireIdeasMember(context);
  return await atomicallyOn(database)(async (transaction) => await read(transaction, context));
};

/** A write: a session, a full member, then the session still live and the write, in one transaction. */
const writeIdeas = async <Answer>(
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireIdeasMember(context);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await write(transaction, context);
  });
};

/**
 * `GET …/ideas?view=&sort=&kind=&source=&cursor=&limit=`, `?messageId=` or `?workItemId=` — a page of a view, the idea a message
 * became, or the idea a work item came from.
 */
export const listIdeas = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<IdeaPage> =>
  await readIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const query = validated(IdeaQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
    if ('messageId' in query) return await ideaOfMessage(transaction, context, query.messageId);
    if ('workItemId' in query) return await ideaOfWorkItem(transaction, context, query.workItemId);
    return await ideaPage(transaction, context, query);
  });

/** `GET …/ideas/:ideaId` — by its id or its `F-n` key: the idea, its notes and its history. */
export const getIdea = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  idOrKey: string,
): Promise<IdeaDetailAnswer> =>
  await readIdeas(
    dependencies,
    request,
    workspaceId,
    async (transaction, context) => await ideaDetail(transaction, context, ideaNameOf(idOrKey)),
  );

/** `GET …/ideas/summary` — the rail's count. */
export const getIdeaSummary = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<IdeaSummary> =>
  await readIdeas(
    dependencies,
    request,
    workspaceId,
    async (transaction, context) => await ideaSummary(transaction, context),
  );

/** `GET …/ideas/similar?title=&except=` — the awaiting ideas whose titles share the most words with `title`. */
export const getSimilarIdeas = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<IdeaSimilarAnswer> =>
  await readIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const query = validated(IdeaSimilarQuery, queryOf(new URL(request.url)), IN_CHARACTERS);
    return await similarIdeas(transaction, context, query);
  });

/** `PATCH …/ideas/:ideaId` — its author while it is new, or a decider: `200` with the idea edited. */
export const patchIdea = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<Idea> =>
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(UpdateIdeaRequest, body, IN_CHARACTERS);
    return await editIdea(transaction, dependencies.clock, context, ideaId, input);
  });

/** `DELETE …/ideas/:ideaId` — its author while it is new and unmarked by others, or a decider until it becomes work: `204`. */
export const removeIdea = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
): Promise<void> => {
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    await deleteIdea(transaction, context, ideaId);
  });
};

/** A field of a body not yet checked, when it names one. */
const fieldOf = (body: unknown, field: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[field] : undefined;

/** The `source` a body not yet checked names, when it names one. */
const sourceOf = (body: unknown): unknown => fieldOf(body, 'source');

/** Yap's, Sonra's and Hayır's shapes, each its own. */
const DECISION_SHAPES = DecideIdeaRequest.anyOf;

/** `POST …/ideas` — `201` with the idea captured, `200` with the one the same request captured before. */
export const postIdea = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<CapturedIdea> =>
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    // A body that does not say chat is checked against the desk's and the phone's shape alone, so a refusal names its field.
    const shape = sourceOf(body) === 'chat' ? CaptureIdeaRequest : CaptureIdeaFromDevice;
    const input = validated(shape, body, IN_CHARACTERS);
    return await captureIdea(transaction, dependencies.clock, context, input);
  });

/** `PUT|DELETE …/ideas/:ideaId/vote|follow` — `204`, whether or not the mark was there before. */
export const putIdeaMark = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  mark: IdeaMark,
  on: boolean,
): Promise<void> => {
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    await setIdeaMark(transaction, dependencies.clock, context, ideaId, mark, on);
  });
};

/** `PUT …/ideas/:ideaId/seen` — `204`. */
export const putIdeaSeen = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
): Promise<void> => {
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    await markIdeaSeen(transaction, dependencies.clock, context, ideaId);
  });
};

/** `PUT …/ideas/:ideaId/score` — `200` with the idea scored (any full member). */
export const putIdeaScore = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<Idea> =>
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(ScoreIdeaRequest, body);
    return await scoreIdea(transaction, dependencies.clock, context, ideaId, input);
  });

/**
 * A decider's write: a session, a full member who is an owner or an admin (`403 IDEA_DECIDERS_ONLY` before the body is read),
 * then the session still live and the write in one transaction, and the notices it wrote announced once it has committed.
 */
const decideOnIdeas = async <Answer>(
  { auth, database, clock, inbox }: Dependencies,
  request: Request,
  workspaceId: string,
  write: (
    transaction: ProjectsTx,
    context: WorkspaceContext,
  ) => Promise<{ readonly answer: Answer; readonly told: readonly WrittenNotice[] }>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireIdeasMember(context);
  requireIdeaDecider(context);
  const { answer, told } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await write(transaction, context);
  });
  await inbox.announce(told);
  return answer;
};

/** `POST …/ideas/:ideaId/decision` — Yap, Sonra or Hayır, or a change of one: `200` with the idea and the line written. */
export const postIdeaDecision = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<IdeaChange> =>
  await decideOnIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    // A body that names a decision is checked against that decision's shape alone, so a refusal names the field that broke it.
    const value = fieldOf(body, 'value');
    const shape =
      DECISION_SHAPES.find((variant) => variant.properties.value.const === value) ??
      DecideIdeaRequest;
    const input: DecideIdeaRequest = validated(shape, body, IN_CHARACTERS);
    const { change, told } = await decideIdea(
      transaction,
      dependencies.clock,
      context,
      ideaId,
      input,
      dependencies.inbox,
    );
    return { answer: change, told };
  });

/** `POST …/ideas/:ideaId/reconsider` — a Sonra back now: `200` with the idea and the line written. */
export const postIdeaReconsider = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
): Promise<IdeaChange> =>
  await decideOnIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const { change, told } = await reconsiderIdea(
      transaction,
      dependencies.clock,
      context,
      ideaId,
      dependencies.inbox,
    );
    return { answer: change, told };
  });

/** `POST …/ideas/:ideaId/merge` — into another idea: `200` with the idea kept and the line its undo names. */
export const postIdeaMerge = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<IdeaChange> =>
  await decideOnIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(MergeIdeaRequest, body);
    return {
      answer: await mergeIdea(transaction, dependencies.clock, context, ideaId, input),
      told: [],
    };
  });

/** `POST …/ideas/:ideaId/undo` — the toast's Undo of the caller's latest change: `200` with the idea as it is after. */
export const postIdeaUndo = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<Idea> =>
  await decideOnIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(UndoIdeaRequest, body);
    return {
      answer: await undoIdeaLine(transaction, dependencies.clock, context, ideaId, input),
      told: [],
    };
  });

/** A single item's and an epic's shapes, each its own. */
const CONVERT_SHAPES = ConvertIdeaRequest.anyOf;

/**
 * `POST …/ideas/:ideaId/convert` — a decider's: `201` with the idea, its line and the work it became, `200` with what the same
 * request made before. A project named that is archived is refused before the rest of the body is read, as a make's is; the make
 * runs again once when its siblings' order had no room (`withRoomToPlace`), and what it told is announced after it commits.
 */
export const postIdeaConvert = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<ConvertAnswer> => {
  const { auth, database, clock, inbox, permissions } = dependencies;
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireIdeasMember(context);
  requireIdeaDecider(context);
  const convert = async (): Promise<ConvertAnswer> =>
    await atomicallyOn(database)(async (transaction) => {
      await requireLiveSession(transaction, clock, sessionId);
      await requireProjectInUse(transaction, context, idIn(body, 'projectId'));
      // A body that names its shape is checked against that shape alone, so a refusal names the field that broke it.
      const shape = fieldOf(body, 'shape');
      const variant =
        CONVERT_SHAPES.find((candidate) => candidate.properties.shape.const === shape) ??
        ConvertIdeaRequest;
      const input: ConvertIdeaRequest = validated(variant, body, IN_CHARACTERS);
      return await convertIdea(transaction, clock, context, permissions, ideaId, input, inbox);
    });
  const answer = await withRoomToPlace(database, context, convert);
  await inbox.announce(answer.told);
  return answer;
};

/** `POST …/ideas/:ideaId/notes` — `201` with the note written, `200` with the one the same request wrote before. */
export const postIdeaNote = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  ideaId: string,
  body: unknown,
): Promise<WrittenNote> =>
  await writeIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(AddIdeaNoteRequest, body, IN_CHARACTERS);
    return await addIdeaNote(transaction, dependencies.clock, context, ideaId, input);
  });
