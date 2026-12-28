import { createContext, useContext, useMemo } from 'react';
import { usePersonalFetch } from '../../data/person';
import { createAdministrationClient } from './client';

type AdministrationClient = ReturnType<typeof createAdministrationClient>;
const Context = createContext<AdministrationClient | null>(null);
export const AdministrationClientProvider = Context.Provider;
export const useAdministrationClient = (): AdministrationClient => {
  const given = useContext(Context);
  const fetchFn = usePersonalFetch();
  return useMemo(() => given ?? createAdministrationClient(fetchFn), [given, fetchFn]);
};
