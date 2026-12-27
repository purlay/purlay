/** The address of a project's screen, which holds the view shown, what it shows and the item open in the panel. */
import { useCallback } from 'react';
import { useRoute } from '../../router/router-provider';

/** What changes in the address: a parameter's new value, or `null` to leave it out. */
export type AddressChanges = Readonly<Record<string, string | null>>;

/** The address with what changed in it, every other parameter as it was. */
export const addressWith = (path: string, search: string, changes: AddressChanges): string => {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const query = params.toString();
  return query === '' ? path : `${path}?${query}`;
};

/** Goes to this screen's address with something changed in it; `replace` leaves no step for Back. */
export const useGo = (): ((changes: AddressChanges, replace?: boolean) => void) => {
  const { navigate, search, pathname } = useRoute();
  return useCallback(
    (changes, replace = false): void => {
      navigate(addressWith(pathname, search, changes), { replace });
    },
    [navigate, pathname, search],
  );
};
