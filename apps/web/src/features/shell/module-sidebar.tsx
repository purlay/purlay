/**
 * What a module adds to the band at its column's head (design §6.34: Projects' New item), loaded from its manifest with its
 * sidebar's chunk, as a settings page is (D-305): the shell carries none of it, and draws nothing while it comes. The column's
 * body is the module's declaration, drawn by the shell (`nav-levels.tsx`, D-376).
 */
import { lazy, Suspense } from 'react';
import type { ModuleManifest } from '../../modules/manifest';

type SidebarSlot = NonNullable<ModuleManifest['sidebar']>;

const heads = new Map<string, React.LazyExoticComponent<React.ComponentType>>();

export const ModuleSidebarHead = ({
  module,
}: {
  readonly module: { readonly id: string; readonly sidebar: SidebarSlot };
}): React.JSX.Element | null => {
  const load = module.sidebar.head;
  if (load === undefined) return null;
  const Head = heads.get(module.id) ?? lazy(load);
  heads.set(module.id, Head);
  return (
    <Suspense fallback={null}>
      <Head />
    </Suspense>
  );
};
