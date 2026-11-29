/**
 * The tables projects may name (D-271, `MODULES.md` §4, §5): its own, which `TABLE_OWNERS` says, and the core's it reads.
 * Adding a core table here is a line a reviewer reads.
 */
import type { ModuleDb, ModuleSchema, ModuleTransaction } from '@purlay/db';

export const CORE_READS = ['workspaces'] as const;

type ProjectsSchema = ModuleSchema<'projects', (typeof CORE_READS)[number]>;
export type ProjectsDb = ModuleDb<ProjectsSchema>;
export type ProjectsTx = ModuleTransaction<ProjectsSchema>;
