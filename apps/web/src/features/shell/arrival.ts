/**
 * What the page a person was brought back to says (D-546), held in memory and never in the address. It belongs to that one
 * visit: it is kept with the router's match, which is a new object at every move, and is put away once the act is done.
 */
import { useSyncExternalStore } from 'react';
import type { Match } from '../../router/routes';
import { useLocationNow, useRoute } from '../../router/router-provider';
import type { FrontDoorTarget } from './front-door';
import { browserReturnStorage, forgetReturnPlace, type ReturnAct } from './return-place';

let arrival: { readonly match: Match; readonly act: ReturnAct } | null = null;
const listeners = new Set<() => void>();

const hold = (next: typeof arrival): void => {
  arrival = next;
  for (const listener of listeners) listener();
};

export const announceArrival = (match: Match, act: ReturnAct): void => {
  hold({ match, act });
};

/**
 * What a sign-in does with a kept page once the front door has said where the person goes: the page is forgotten, whoever
 * signed in, and where it is the way they are taken there. False leaves the going on to the caller.
 */
export const useReturnTo = (): ((target: FrontDoorTarget | null) => boolean) => {
  const { navigate } = useRoute();
  const locationNow = useLocationNow();
  return (target) => {
    if (target === null) return false;
    forgetReturnPlace(browserReturnStorage());
    if (target.to !== 'back') return false;
    navigate(target.href, { replace: true });
    announceArrival(locationNow().match, target.act);
    return true;
  };
};

/** Something was done since the person arrived: "nothing has been done yet" is no longer true. */
export const settleArrival = (): void => {
  if (arrival !== null) hold(null);
};

const subscribe = (onChange: () => void): (() => void) => {
  listeners.add(onChange);
  return (): void => {
    listeners.delete(onChange);
  };
};
const read = (): typeof arrival => arrival;

/** The act the person was brought back to this page for, or null. */
export const useArrival = (): ReturnAct | null => {
  const { match } = useRoute();
  const held = useSyncExternalStore(subscribe, read, read);
  return held?.match === match ? held.act : null;
};
