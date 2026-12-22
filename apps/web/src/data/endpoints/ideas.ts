// Fikirler's client (D-450): a place of the projects module, its ideas, their decisions and what the rail counts.
import {
  ConvertedIdea,
  Idea,
  IdeaChange,
  IdeaDetailAnswer,
  IdeaNote,
  IdeaPage,
  IdeaSummary,
  type AddIdeaNoteRequest,
  type CaptureIdeaRequest,
  type ConvertIdeaRequest,
  type DecideIdeaRequest,
  type IdeaFromMessageRequest,
  type IdeaKind,
  type IdeaSort,
  type IdeaSource,
  type IdeaView,
  type ScoreIdeaRequest,
  type UpdateIdeaRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

/** A list's page as the screens ask for it: a view, its order, its filters and where the page starts. */
interface IdeaListQuery {
  readonly view: IdeaView;
  readonly sort?: IdeaSort;
  readonly kind?: IdeaKind;
  readonly source?: IdeaSource;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface IdeasApi {
  /** A keyset page of one view, in its order (D-450). */
  readonly ideas: (
    workspaceId: string,
    query: IdeaListQuery,
    signal?: AbortSignal,
  ) => Promise<IdeaPage>;
  /** One idea, by its id or its key (`F-59`), with its notes and its history. */
  readonly idea: (
    workspaceId: string,
    idOrKey: string,
    signal?: AbortSignal,
  ) => Promise<IdeaDetailAnswer>;
  /** What the rail counts for the caller: `0` for whoever may not decide. */
  readonly ideaSummary: (workspaceId: string, signal?: AbortSignal) => Promise<IdeaSummary>;
  /** The idea a chat message became, or `null` when it became none (the message menu's "Fikri aç"). */
  readonly ideaOfMessage: (
    workspaceId: string,
    messageId: string,
    signal?: AbortSignal,
  ) => Promise<Idea | null>;
  /**
   * The idea a work item came from (its own item, or a sub-item the convert made), or `null` for an item no idea became (the
   * item panel's Idea row).
   */
  readonly ideaOfWorkItem: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<Idea | null>;
  /** A capture, by the client's own id: the same id sent again answers the idea it made. */
  readonly captureIdea: (workspaceId: string, input: CaptureIdeaRequest) => Promise<Idea>;
  /**
   * A chat message becomes an idea, through chat's door (D-460): the idea it made under this id, or the one the message had
   * already become, whoever made it (its id is then not this one).
   */
  readonly ideaFromMessage: (messageId: string, input: IdeaFromMessageRequest) => Promise<Idea>;
  /** Its author while it is new, or an owner or an admin: the title, the note, the detail. */
  readonly updateIdea: (
    workspaceId: string,
    ideaId: string,
    input: UpdateIdeaRequest,
  ) => Promise<Idea>;
  /** A capture's own undo, or an owner's or an admin's delete: the idea goes for real. */
  readonly deleteIdea: (workspaceId: string, ideaId: string) => Promise<void>;
  readonly voteIdea: (workspaceId: string, ideaId: string) => Promise<void>;
  readonly unvoteIdea: (workspaceId: string, ideaId: string) => Promise<void>;
  readonly followIdea: (workspaceId: string, ideaId: string) => Promise<void>;
  readonly unfollowIdea: (workspaceId: string, ideaId: string) => Promise<void>;
  /** The caller opened it: it leaves the rail's count. */
  readonly markIdeaSeen: (workspaceId: string, ideaId: string) => Promise<void>;
  readonly addIdeaNote: (
    workspaceId: string,
    ideaId: string,
    input: AddIdeaNoteRequest,
  ) => Promise<IdeaNote>;
  readonly scoreIdea: (
    workspaceId: string,
    ideaId: string,
    input: ScoreIdeaRequest,
  ) => Promise<Idea>;
  /** Owners and admins: Yap, Sonra or Hayır, over the decision the client saw (`basedOn`). */
  readonly decideIdea: (
    workspaceId: string,
    ideaId: string,
    input: DecideIdeaRequest,
  ) => Promise<IdeaChange>;
  /** A Sonra brought back before its day. */
  readonly reconsiderIdea: (workspaceId: string, ideaId: string) => Promise<IdeaChange>;
  /** The toast's Undo of the change that wrote `eventId`. */
  readonly undoIdea: (workspaceId: string, ideaId: string, eventId: string) => Promise<Idea>;
  /** Owners and admins: an idea decided Yap becomes work, once; the same `id` again answers the work it made. */
  readonly convertIdea: (
    workspaceId: string,
    ideaId: string,
    input: ConvertIdeaRequest,
  ) => Promise<ConvertedIdea>;
}

const ideasOf = (workspaceId: string): string => `/api/workspaces/${at(workspaceId)}/ideas`;
const ideaOf = (workspaceId: string, ideaId: string): string =>
  `${ideasOf(workspaceId)}/${at(ideaId)}`;

export const createIdeasApi = (http: Http): IdeasApi => ({
  ideas: (workspaceId, query, signal) =>
    http.request('GET', ideasOf(workspaceId), IdeaPage, options({ query: { ...query } }, signal)),
  idea: (workspaceId, idOrKey, signal) =>
    http.request('GET', ideaOf(workspaceId, idOrKey), IdeaDetailAnswer, options({}, signal)),
  ideaSummary: (workspaceId, signal) =>
    http.request('GET', `${ideasOf(workspaceId)}/summary`, IdeaSummary, options({}, signal)),
  ideaOfMessage: async (workspaceId, messageId, signal): Promise<Idea | null> => {
    const page = await http.request(
      'GET',
      ideasOf(workspaceId),
      IdeaPage,
      options({ query: { messageId } }, signal),
    );
    return page.data[0] ?? null;
  },
  ideaOfWorkItem: async (workspaceId, itemId, signal): Promise<Idea | null> => {
    const page = await http.request(
      'GET',
      ideasOf(workspaceId),
      IdeaPage,
      options({ query: { workItemId: itemId } }, signal),
    );
    return page.data[0] ?? null;
  },
  captureIdea: (workspaceId, input) =>
    http.request('POST', ideasOf(workspaceId), Idea, options({ body: input })),
  ideaFromMessage: (messageId, input) =>
    http.request('POST', `/api/messages/${at(messageId)}/idea`, Idea, options({ body: input })),
  updateIdea: (workspaceId, ideaId, input) =>
    http.request('PATCH', ideaOf(workspaceId, ideaId), Idea, options({ body: input })),
  deleteIdea: (workspaceId, ideaId) => http.send('DELETE', ideaOf(workspaceId, ideaId), options()),
  voteIdea: (workspaceId, ideaId) =>
    http.send('PUT', `${ideaOf(workspaceId, ideaId)}/vote`, options()),
  unvoteIdea: (workspaceId, ideaId) =>
    http.send('DELETE', `${ideaOf(workspaceId, ideaId)}/vote`, options()),
  followIdea: (workspaceId, ideaId) =>
    http.send('PUT', `${ideaOf(workspaceId, ideaId)}/follow`, options()),
  unfollowIdea: (workspaceId, ideaId) =>
    http.send('DELETE', `${ideaOf(workspaceId, ideaId)}/follow`, options()),
  markIdeaSeen: (workspaceId, ideaId) =>
    http.send('PUT', `${ideaOf(workspaceId, ideaId)}/seen`, options()),
  addIdeaNote: (workspaceId, ideaId, input) =>
    http.request(
      'POST',
      `${ideaOf(workspaceId, ideaId)}/notes`,
      IdeaNote,
      options({ body: input }),
    ),
  scoreIdea: (workspaceId, ideaId, input) =>
    http.request('PUT', `${ideaOf(workspaceId, ideaId)}/score`, Idea, options({ body: input })),
  decideIdea: (workspaceId, ideaId, input) =>
    http.request(
      'POST',
      `${ideaOf(workspaceId, ideaId)}/decision`,
      IdeaChange,
      options({ body: input }),
    ),
  reconsiderIdea: (workspaceId, ideaId) =>
    http.request('POST', `${ideaOf(workspaceId, ideaId)}/reconsider`, IdeaChange, options()),
  undoIdea: (workspaceId, ideaId, eventId) =>
    http.request(
      'POST',
      `${ideaOf(workspaceId, ideaId)}/undo`,
      Idea,
      options({ body: { eventId } }),
    ),
  convertIdea: (workspaceId, ideaId, input) =>
    http.request(
      'POST',
      `${ideaOf(workspaceId, ideaId)}/convert`,
      ConvertedIdea,
      options({ body: input }),
    ),
});
