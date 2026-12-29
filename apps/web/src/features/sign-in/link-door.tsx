/**
 * The door of a page whose link carries its token in the fragment (D-138 §4). The token is taken out of the address as the
 * route is matched, before the page's own code is asked for: it is in no history, no screen being shared and no log however
 * long that code takes, or if it never comes. It is held here, in memory, for as long as the route stands. A link pasted
 * into the tab that already shows the page changes only the fragment, which loads nothing again, so it is read then too.
 */
import { useLayoutEffect, useMemo, useState } from 'react';
import { browserInvitationPorts } from '../invitations/pending';

const FRAGMENT = /^#([0-9a-f]{64})$/;

/** The token, or nothing for a fragment that is not one. */
export const readFragmentToken = (hash: string): string | null => FRAGMENT.exec(hash)?.[1] ?? null;

export interface ArrivedLink {
  /** Whether there was a fragment at all. */
  readonly present: boolean;
  readonly token: string | null;
}

const arrivedNow = (): ArrivedLink => ({
  present: window.location.hash !== '',
  token: readFragmentToken(window.location.hash),
});

interface LinkDoorProps {
  /** The page's address, without a fragment. */
  readonly page: string;
  /** Asked for only once the address is clean. */
  readonly children: (link: ArrivedLink) => React.ReactNode;
}

export const LinkDoor = ({ page, children }: LinkDoorProps): React.ReactNode => {
  const [arrived, setArrived] = useState(arrivedNow);
  const [clean, setClean] = useState(false);
  const ports = useMemo(browserInvitationPorts, []);
  useLayoutEffect(() => {
    const strip = (): void => {
      if (window.location.hash !== '') ports.replace(page);
    };
    const read = (): void => {
      if (window.location.hash === '') return;
      setArrived(arrivedNow());
      strip();
    };
    strip();
    setClean(true);
    window.addEventListener('hashchange', read);
    return (): void => {
      window.removeEventListener('hashchange', read);
    };
  }, [ports, page]);
  return clean ? children(arrived) : null;
};
