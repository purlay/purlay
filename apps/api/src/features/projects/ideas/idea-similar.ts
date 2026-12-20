/**
 * Similar ideas (D-450 §3, plan PR 3): the ideas awaiting a decision whose titles share words with a title being typed or edited,
 * no AI. A word is a run of letters and digits of at least `IDEA_SIMILAR_WORD_MIN` characters, the first
 * `IDEA_SIMILAR_WORDS_MAX` of the title, each once; an idea shares it when its title holds it, compared as the workspace-wide
 * find compares (`purlay_fold_bare`: I, ı, İ and i are one letter, and the marks are folded away, so "sube" finds "Şube"), and a
 * `%` or `_` typed is a character, not a pattern. Those sharing the most words come first, then the newest, at most
 * `IDEA_SIMILAR_MAX`. Only an idea still awaiting a decision is offered: it is the only kind that is merged.
 *
 * Three statements, whatever the title: the ranking over the workspace's awaiting ideas (a few hundred at most, so no index of
 * their words), then the ideas found and their work.
 */
import type { AliasableExpression, ExpressionBuilder } from '@purlay/db';
import {
  IDEA_SIMILAR_MAX,
  IDEA_SIMILAR_WORDS_MAX,
  IDEA_SIMILAR_WORD_MIN,
  type IdeaSimilarAnswer,
  type IdeaSimilarQuery,
} from '@purlay/types';
import { literalPattern } from '../../../platform/like-pattern';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsSchema, ProjectsTx } from '../schema';
import { ideasByIds } from './idea-read';

/** The words of a title a match is made on, each once, in the order typed. */
export const titleWords = (title: string): readonly string[] => {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const word of title.split(/[^\p{L}\p{N}]+/u)) {
    const key = word.toLocaleLowerCase('tr');
    if (Array.from(word).length < IDEA_SIMILAR_WORD_MIN || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
    if (words.length === IDEA_SIMILAR_WORDS_MAX) break;
  }
  return words;
};

/** How many of the words an idea's title holds: one for each it holds, summed, as an integer expression of the row. */
const sharedWords = (
  eb: ExpressionBuilder<ProjectsSchema, 'ideas'>,
  words: readonly [string, ...string[]],
): AliasableExpression<number> => {
  const holds = (word: string): AliasableExpression<number> =>
    eb
      .case()
      .when(
        eb(
          eb.fn<string>('purlay_fold_bare', ['ideas.title']),
          'like',
          eb.fn<string>('purlay_fold_bare', [eb.val(literalPattern(word))]),
        ),
      )
      .then(1)
      .else(0)
      .end();
  const [first, ...rest] = words;
  return rest.reduce<AliasableExpression<number>>(
    (sum, word) => eb(sum, '+', holds(word)).$castTo<number>(),
    holds(first),
  );
};

/** `GET …/ideas/similar?title=&except=` — the closest awaiting ideas, those sharing the most words first. */
export const similarIdeas = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  query: IdeaSimilarQuery,
): Promise<IdeaSimilarAnswer> => {
  const [first, ...rest] = titleWords(query.title);
  if (first === undefined) return { data: [] };
  let awaiting = transaction
    .selectFrom('ideas')
    .select((eb) => ['ideas.id', 'ideas.number', sharedWords(eb, [first, ...rest]).as('shared')])
    .where('ideas.workspace_id', '=', context.workspaceId)
    .where('ideas.status', 'in', ['new', 'evaluating']);
  if (query.except !== undefined) awaiting = awaiting.where('ideas.id', '<>', query.except);
  const found = await transaction
    .selectFrom(awaiting.as('ranked'))
    .select('ranked.id')
    .where('ranked.shared', '>', 0)
    .orderBy('ranked.shared', 'desc')
    .orderBy('ranked.number', 'desc')
    .limit(IDEA_SIMILAR_MAX)
    .execute();
  return {
    data: await ideasByIds(
      transaction,
      context,
      found.map((row) => row.id),
    ),
  };
};
