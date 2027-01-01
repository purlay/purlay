/**
 * The page a person is brought back to after signing in again for an act that asked for a recent sign-in (D-546): the page,
 * who they were and the act, kept in the tab's `sessionStorage` over the sign-out, a provider's round trip included.
 *
 * Only this app's own page is returned to: the address must be spelled exactly as the router spells the route it matches, so
 * `//host`, a backslash, a scheme, a query or a dot segment is no page. Only the same person is returned, and `forgetReturnPlace`
 * is called as soon as it has been read, whoever signed in. Returning does nothing by itself.
 */
import { matchRoute, spell } from '../../router/routes';

const RETURN_ACTS = [
  'grant',
  'twoFactorOff',
  'passwordLink',
  'change',
  'password',
  'erase',
  'identity',
  'email',
  'passkey',
] as const;
export type ReturnAct = (typeof RETURN_ACTS)[number];

export interface ReturnPlace {
  readonly path: string;
  readonly userId: string;
  readonly act: ReturnAct;
}

export type ReturnStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'purlay.return';

/** The tab's storage, or nothing where the browser does not let it be reached: then nobody is brought back. */
export const browserReturnStorage = (): ReturnStorage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const isPageHere = (path: string): boolean => {
  const match = matchRoute(path);
  if (match.name === 'notFound' || spell(match.name, match.params) !== path) return false;
  // The browser reads a dot segment as a step up, to another page than the one matched.
  return !Object.values<string>(match.params).some((part) => part === '.' || part === '..');
};

const isAct = (value: unknown): value is ReturnAct =>
  (RETURN_ACTS as readonly unknown[]).includes(value);

export const keepReturnPlace = (storage: ReturnStorage | null, place: ReturnPlace): void => {
  try {
    storage?.setItem(KEY, JSON.stringify(place));
  } catch {
    // A full or blocked store: the sign-in goes on, and ends at the front door.
  }
};

/** The page to bring this person back to; reading forgets nothing, so that a screen may ask while it is drawn. */
export const returnPlaceFor = (
  storage: ReturnStorage | null,
  userId: string,
): Omit<ReturnPlace, 'userId'> | null => {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null) return null;
    const { path, userId: theirs, act } = kept as Partial<Record<keyof ReturnPlace, unknown>>;
    if (theirs !== userId || typeof path !== 'string' || !isAct(act) || !isPageHere(path))
      return null;
    return { path, act };
  } catch {
    // Unreadable storage, or not what was written there.
    return null;
  }
};

export const forgetReturnPlace = (storage: ReturnStorage | null): void => {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to forget.
  }
};
