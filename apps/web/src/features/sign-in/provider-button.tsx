/**
 * A way of signing in that is a page of somebody else's: a link to one of this server's own addresses
 * (`/auth/github`, `/auth/oidc`), which the browser follows by itself — unless the page has something to do
 * first (`before`), as the invitation page does: it asks for its passport, and only once the server has given
 * it (the cookie is set by that answer) does the page leave. A `before` that fails keeps the person here and
 * says why; nothing else happens. On the sign-in card it takes the card as it leaves (`one-way.tsx`), and does nothing while
 * another way has it. The two buttons are this and a mark, so what a click does is one thing. It is the
 * card's control height, as the fields and **Sign in** under it are: one row of equal controls, not one taller than the rest.
 */
import { useState } from 'react';
import { Icon, type GlyphName } from '../../components/icon';
import { buttonStyle } from '../../ui/button';
import { cn } from '../../ui/cn';
import { leave } from './leave';
import { useWay } from './one-way';

export interface ProviderButtonProps {
  readonly variant?: 'primary' | 'secondary';
  /** What must be done before leaving; it handles its own failure and says whether to go on. */
  readonly before?: () => Promise<boolean>;
}

export const ProviderButton = ({
  href,
  icon,
  label,
  variant = 'primary',
  before,
}: ProviderButtonProps & {
  /** One of this server's own paths: the page leaves for it. */
  readonly href: string;
  readonly icon: GlyphName;
  readonly label: string;
}): React.JSX.Element => {
  const [busy, setBusy] = useState(false);
  const way = useWay();

  const pressed = (event: React.MouseEvent): void => {
    // Into another tab or window: this page stays, and so does its card. Not where something must be done before leaving.
    const elsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0;
    if (elsewhere && before === undefined) return;
    if (busy || !way.take()) {
      event.preventDefault();
      return;
    }
    if (before === undefined) {
      way.leave();
      return;
    }
    event.preventDefault();
    setBusy(true);
    void before().then((goOn) => {
      // Going: stay busy until the page is gone, so it cannot be pressed twice on the way.
      if (goOn) {
        way.leave();
        leave.to(href);
      } else {
        way.free();
        setBusy(false);
      }
    });
  };

  return (
    // A plain anchor on purpose: the browser must leave this page.
    <a
      href={href}
      aria-busy={busy || undefined}
      aria-disabled={way.held || undefined}
      data-waiting={way.held ? '' : undefined}
      className={cn(buttonStyle(variant), 'w-full', busy && 'pointer-events-none')}
      onClick={pressed}
    >
      <Icon name={icon} />
      {label}
    </a>
  );
};
