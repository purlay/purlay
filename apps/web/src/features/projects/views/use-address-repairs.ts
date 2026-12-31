/** The address put right where it names what cannot be shown, each said once where there is something to say. */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { takeCarriedListDensity } from '../parts/density';
import { useWorkToast } from '../parts/work-toast';
import { filterIn, knownFilter, type KnownValues } from './more-filters';
import { VIEW_PARAM, standardView } from './project-views';
import type { AddressState } from './use-address-state';
import type { OpenedView } from './use-opened-view';
import { nameOf } from './view-names';
import { CLEARED_STATE, addressOf } from './view-state';

export type AddressRepairsInputs = Pick<
  OpenedView,
  'views' | 'opening' | 'pending' | 'unavailable' | 'unknown' | 'currentId'
> &
  Pick<AddressState, 'kind' | 'base' | 'state' | 'dropped' | 'go'> & {
    readonly known: KnownValues | null;
    readonly search: string;
  };

export const useAddressRepairs = ({
  views,
  opening,
  pending,
  unavailable,
  unknown,
  currentId,
  kind,
  base,
  state,
  dropped,
  go,
  known,
  search,
}: AddressRepairsInputs): void => {
  const { t } = useI18n();
  const { show } = useWorkToast();

  // A filter that names what the project no longer holds: said once, and the address put right where it named it.
  const saidDropped = useRef<string | null>(null);
  useEffect(() => {
    if (!dropped) {
      saidDropped.current = null;
      return;
    }
    if (saidDropped.current === currentId) return;
    saidDropped.current = currentId;
    show({ tone: 'error', message: t('projects.toolbar.filterDropped') });
    if (known !== null && knownFilter(filterIn(search), known).dropped)
      go(addressOf(base, state, kind), true);
  }, [dropped, currentId, known, search, base, state, show, t, go, kind]);

  // A view the person cannot open: the default instead, said once, its parameters gone with it.
  const openingName = nameOf(t, views, opening);
  useEffect(() => {
    if (!unavailable) return;
    show({ tone: 'error', message: t('projects.views.unavailable', { name: openingName }) });
    go({ [VIEW_PARAM]: null, ...CLEARED_STATE }, true);
  }, [unavailable, openingName, show, t, go]);

  // An address naming a view that is not one (an old or mistyped link) opens the default, as before.
  useEffect(() => {
    if (unknown) go({ [VIEW_PARAM]: null }, true);
  }, [unknown, go]);

  // This device's old density becomes the standard List's, once (plan PR 5c, review N5): the first standard List shown after the
  // release carries it in its address, which is where that List keeps its density. A saved view, a Board and a link that names
  // a density are not it; nor is an address still being put right by the effects above, which would write over this one.
  const standardList = currentId === standardView('list').id;
  const namesDensity = new URLSearchParams(search).has('density');
  const addressSettled = !pending && !unavailable && !unknown && !dropped;
  useEffect(() => {
    if (!addressSettled || !standardList || namesDensity) return;
    const carried = takeCarriedListDensity();
    if (carried !== null) go({ density: carried }, true);
  }, [addressSettled, standardList, namesDensity, go]);
};
