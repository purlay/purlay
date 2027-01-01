/**
 * The words a workspace does not allow (D-480): its owners and admins read and change the list, and nobody else is shown it.
 * What it refuses, and how a word is recognised, is `platform/forbidden-words.ts`.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  FORBIDDEN_WORDS_MAX,
  type ChangeForbiddenWordsRequest,
  type ForbiddenWords,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { foldedWord } from '../../platform/forbidden-words';
import {
  requireWorkspaceMembership,
  workspaceNotFound,
  type WorkspaceContext,
} from '../../platform/tenancy';
import { recordAudit } from '../audit/audit';
import { STARTER_WORDS } from './forbidden-words-starter';
import { existingWorkspace, openWorkspace } from '../../platform/workspace-standing';

const managersOnly = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only an owner or admin can see or change the forbidden words.',
  });

/** One order for every reader, whatever order the words were added in. */
const inOrder = (words: readonly string[]): string[] =>
  [...words].sort((one, other) => one.localeCompare(other, 'tr'));

export const readForbiddenWords = async (
  executor: Executor,
  context: WorkspaceContext,
): Promise<ForbiddenWords> => {
  if (context.role === 'member') throw managersOnly();
  const workspace = await executor
    .selectFrom('workspaces')
    .select('forbidden_words')
    .where('id', '=', context.workspaceId)
    .where(openWorkspace())
    .executeTakeFirst();
  if (workspace === undefined) throw workspaceNotFound();
  return { words: inOrder(workspace.forbidden_words) };
};

/** An entry as it is kept, spaces tidied; one letter, or none, is no word to look for. */
const entryOf = (word: string): string => {
  const kept = word.normalize('NFC').trim().replaceAll(/\s+/gu, ' ');
  if (Array.from(foldedWord(kept)).length < 2) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'A forbidden word needs two letters or more.',
      details: { fields: { add: 'words of two letters or more' } },
    });
  }
  return kept;
};

/**
 * Takes words off the list and adds others. Two spellings of one word are one entry, the first; the row's lock makes two
 * people's changes take turns, and the role is read again under it.
 */
export const changeForbiddenWords = async (
  transaction: Transaction,
  clock: Clock,
  context: WorkspaceContext,
  { add = [], remove = [], starter }: ChangeForbiddenWordsRequest,
): Promise<ForbiddenWords> => {
  if (context.role === 'member') throw managersOnly();
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('forbidden_words')
    .where('id', '=', context.workspaceId)
    .where(existingWorkspace())
    .forUpdate()
    .executeTakeFirst();
  if (workspace === undefined) throw workspaceNotFound();
  const current = await requireWorkspaceMembership(
    transaction,
    context.userId,
    context.workspaceId,
  );
  if (current.role === 'member') throw managersOnly();

  const before = new Map(workspace.forbidden_words.map((word) => [foldedWord(word), word]));
  const next = new Map(before);
  for (const word of remove) next.delete(foldedWord(word));
  for (const word of [...add.map(entryOf), ...(starter === true ? STARTER_WORDS : [])]) {
    const form = foldedWord(word);
    if (!next.has(form)) next.set(form, before.get(form) ?? word);
  }
  const added = [...next.keys()].filter((form) => !before.has(form)).length;
  const removed = [...before.keys()].filter((form) => !next.has(form)).length;
  const words = inOrder([...next.values()]);
  if (added === 0 && removed === 0) return { words };
  if (words.length > FORBIDDEN_WORDS_MAX) {
    throw new AppError({
      code: 'FORBIDDEN_WORDS_LIMIT',
      message: `The list holds ${String(FORBIDDEN_WORDS_MAX)} words at most.`,
    });
  }
  await transaction
    .updateTable('workspaces')
    .set({ forbidden_words: words, updated_at: clock.now() })
    .where('id', '=', context.workspaceId)
    .execute();
  // How many, never which: a list of slurs is no line for the trail.
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'workspace.forbidden_words_changed',
    targetType: 'workspace',
    targetId: context.workspaceId,
    metadata: { added: String(added), removed: String(removed) },
  });
  return { words };
};
