import { useI18n } from '../../i18n/i18n-provider';
import { MODULES } from '../../modules/registry';

/** A module by the name its door on the rail gives it (D-567); one this build has no manifest for goes by its id. */
export const useModuleName = (): ((id: string) => string) => {
  const { t } = useI18n();
  return (id) => {
    const door = MODULES.find((module) => module.id === id)?.rail[0];
    return door === undefined ? id : t(door.label);
  };
};
