/**
 * The door of a page whose link carries its token in the fragment (D-138 §4). The token is taken out of the address as the
 * route is matched, before the page's own code is asked for: it is in no history, no screen being shared and no log however
 * long that code takes, or if it never comes. It is held here, in memory, for as long as the route stands. A link pasted
 * into the tab that already shows the page changes only the fragment, which loads nothing again, so it is read then too,
 * and the page begins again with it.
 */
import { Fragment, useLayoutEffect, useMemo, useState } from 'react';
import { browserInvitationPorts } from '../invitations/pending';

const FRAGMENT = /^#([0-9a-f]{64})$/;

/** The token, or nothing for a fragment that is not one. */
export const readFragmentToken = (hash: string): string | null => FRAGMENT.exec(hash)?.[1] ?? null;

/** What the address held before it was cleaned; the page reads its own shape of a link from it. */
export interface ArrivedLink {
  /** With its `#`; empty where the page was opened without a link. */
  readonly hash: string;
  readonly search: string;
  /** Which of the links opened on this page it is: one after another is told apart by this, never by its token. */
  readonly arrival: number;
  /** The page begins again without the link, as if opened without one. */
  readonly forget: () => void;
}
type Arrived = Omit<ArrivedLink, 'forget'>;

const arrivedAs = (arrival: number): Arrived => ({
  hash: window.location.hash,
  search: window.location.search,
  arrival,
});

interface LinkDoorProps {
  /** The page's address, without a fragment. */
  readonly page: string;
  /** Asked for only once the address is clean. */
  readonly children: (link: ArrivedLink) => React.ReactNode;
}

export const LinkDoor = ({ page, children }: LinkDoorProps): React.ReactNode => {
  const [arrived, setArrived] = useState(() => arrivedAs(0));
  const [clean, setClean] = useState(false);
  const ports = useMemo(browserInvitationPorts, []);
  useLayoutEffect(() => {
    const strip = (): void => {
      if (window.location.hash !== '') ports.replace(page);
    };
    const read = (): void => {
      if (window.location.hash === '') return;
      const next = arrivedAs(0);
      setArrived((last) => ({ ...next, arrival: last.arrival + 1 }));
      strip();
    };
    strip();
    setClean(true);
    window.addEventListener('hashchange', read);
    return (): void => {
      window.removeEventListener('hashchange', read);
    };
  }, [ports, page]);
  const forget = (): void => {
    setArrived(({ arrival }) => ({ hash: '', search: '', arrival: arrival + 1 }));
  };
  return clean ? (
    <Fragment key={arrived.arrival}>{children({ ...arrived, forget })}</Fragment>
  ) : null;
};
