import type { PushLocale } from '@purlay/types';
import type { ProjectsDb } from './schema';

/** The language the person reads Purlay in: a shipped template's names are copied in it, and the overview sorts names by it. */
export const languageOf = async (executor: ProjectsDb, userId: string): Promise<PushLocale> => {
  const person = await executor
    .selectFrom('users')
    .select('locale')
    .where('id', '=', userId)
    .executeTakeFirst();
  return person?.locale === 'tr' ? 'tr' : 'en';
};
