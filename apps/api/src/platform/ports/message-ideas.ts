/**
 * Fikirler's door for a chat message (D-460, `MODULES.md` §4): projects provides it under `projects.ideas`, chat `uses` it.
 *
 * The direction is chat's: chat already knows projects (`optional: ['projects']`) and projects knows nothing of chat, so the
 * module that can say whether a person may read a message is the one that asks, and the module that keeps ideas answers. The
 * caller vouches for the message: it has found it readable by `context`'s person, in `context`'s workspace, before it asks, and
 * the provider stores its id alone (no key across modules). The provider still holds the person to its own rules (a guest is
 * refused) and to a context the framework minted.
 *
 * Types only, as the other ports are.
 */
import type { Executor } from '@purlay/db';
import type { Idea } from '@purlay/types';
import type { Clock } from '../clock';
import type { WorkspaceContext } from '../tenancy';

/** What a message's capture answers: the idea, and whether this request made it (`201`) or found it made (`200`). */
export interface MessageIdea {
  readonly idea: Idea;
  readonly made: boolean;
}

export interface MessageIdeas {
  /**
   * Throws what the provider refuses this person for (a guest: `403 FORBIDDEN`), before the caller reads anything sent, so a
   * refused person's answer never depends on the body. `capture` asks it again.
   */
  readonly admits: (context: WorkspaceContext) => void;
  /**
   * The idea `messageId` became, made now if it became none: one message is one idea, whoever asks. Run in the caller's
   * transaction when `database` is one, so the message's check and the capture commit together.
   */
  readonly capture: (input: {
    readonly database: Executor;
    readonly clock: Clock;
    readonly context: WorkspaceContext;
    readonly messageId: string;
    /** The client's id for the idea (UUIDv7): the same id sent again answers what it made. */
    readonly id: string;
    readonly title: string;
  }) => Promise<MessageIdea>;
}
