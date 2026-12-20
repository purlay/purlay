/**
 * Fikirler through HTTP (D-450): `/api/workspaces/:workspaceId/ideas` and what hangs off it.
 *
 * Every route, reads included, settles who asks before it reads anything sent: a session, then the membership (a stranger
 * `404 WORKSPACE_NOT_FOUND`), then that the member is no guest (`403 FORBIDDEN`). Only then are the body and the query read
 * against their contract, so a guest's answer never depends on what they sent. Nothing here tells a socket: projects has no
 * frame, and a client reads again (`MODULES.md` §11).
 */
import {
  AddIdeaNoteRequest,
  CaptureIdeaFromDevice,
  CaptureIdeaRequest,
  IdeaQuery,
  type IdeaDetailAnswer,
  type IdeaPage,
  type IdeaSummary,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { captureIdea, type CapturedIdea } from '../ideas/ideas';
import { markIdeaSeen, setIdeaMark, type IdeaMark } from '../ideas/idea-marks';
import { addIdeaNote, type WrittenNote } from '../ideas/idea-notes';
import { ideaDetail, ideaOfMessage, ideaPage, ideaSummary } from '../ideas/idea-read';
import { ideaNameOf, requireIdeasMember } from '../ideas/idea-row';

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

/** `GET …/ideas?view=&sort=&kind=&source=&cursor=&limit=`, or `?messageId=` — a page of a view, or the idea a message became. */
export const listIdeas = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<IdeaPage> =>
  await readIdeas(dependencies, request, workspaceId, async (transaction, context) => {
    const query = validated(IdeaQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
    return 'messageId' in query
      ? await ideaOfMessage(transaction, context, query.messageId)
      : await ideaPage(transaction, context, query);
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

/** The `source` a body not yet checked names, when it names one. */
const sourceOf = (body: unknown): unknown =>
  typeof body === 'object' && body !== null
    ? (body as Record<string, unknown>)['source']
    : undefined;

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
