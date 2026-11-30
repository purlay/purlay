/**
 * A module's own sidebar (design §6.10), loaded from its manifest the first time it is drawn, as a settings page is (D-305):
 * the shell carries none of it. While it comes, the column keeps its shape with a few quiet rows.
 */
import { lazy, Suspense } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { ModuleManifest } from '../../modules/manifest';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';

type SidebarSlot = NonNullable<ModuleManifest['sidebar']>;

// One lazy component per module, made once: a new one on each draw would load and mount the sidebar again.
const loaded = new Map<string, React.LazyExoticComponent<React.ComponentType>>();
const componentOf = (
  id: string,
  slot: SidebarSlot,
): React.LazyExoticComponent<React.ComponentType> => {
  const known = loaded.get(id);
  if (known !== undefined) return known;
  const made = lazy(slot.load);
  loaded.set(id, made);
  return made;
};

export const ModuleSidebar = ({
  module,
}: {
  readonly module: { readonly id: string; readonly sidebar: SidebarSlot };
}): React.JSX.Element => {
  const { t } = useI18n();
  const Own = componentOf(module.id, module.sidebar);
  return (
    <Suspense
      fallback={
        <LoadingStatus label={t('common.loading')} className="flex flex-col gap-3 px-4 py-3">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      }
    >
      <Own />
    </Suspense>
  );
};
