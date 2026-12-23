/**
 * The code of the module an address belongs to, in before a test draws it. A module's screens, its sidebar and its rail counts
 * are chunks of their own, and a test that waits a fixed number of turns looked before they were there when they landed late, as
 * they do on a busy machine (#1707, #1799, #2372, #2455). What a screen loads itself on demand is still the test's to read.
 */
import type { ModuleManifest } from '../modules/manifest';
import { MODULES } from '../modules/registry';
import { matchRoute, moduleOf } from '../router/routes';

const MANIFESTS: readonly ModuleManifest[] = MODULES;

/** Reads it for the module whose screen `path` is; for a core screen and an address nobody serves there is none. */
export const readModuleCode = async (path: string): Promise<void> => {
  const match = matchRoute(new URL(path, 'https://purlay.test').pathname);
  const owner = match.name === 'notFound' ? null : moduleOf(match.name);
  const module = MANIFESTS.find((one) => one.id === owner);
  if (module === undefined) return;
  await Promise.all([module.load(), module.sidebar?.source(), module.railCounts?.()]);
};
