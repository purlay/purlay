/** What projects puts in a person's export of their own data (D-241): nothing, as its rows name nobody. */
import type { RawBuilder } from '@purlay/db';
import type { PersonalContribution } from '../../modules/export/personal-catalogue';

export const projectsPersonalExport = {
  id: 'projects',
  tables: [],
  ownSet: ['projects'],
  workspaces: (): RawBuilder<unknown>[] => [],
  excluded: { projects: 'the rows name nobody; add the table when a row becomes a person’s own' },
} satisfies PersonalContribution;
