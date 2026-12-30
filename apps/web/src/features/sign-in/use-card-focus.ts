/**
 * Where the focus goes when one card of a link's page replaces another: its button, or the heading of the form that a Retry
 * brought, since the Retry that was pressed is gone. Nothing moves as the page opens on a card.
 */
import { useEffect, useRef } from 'react';

export type LinkCard = 'reading' | 'ready' | 'failed' | 'gone' | 'done';

export const useCardFocus = (
  card: LinkCard,
  /** The page opens on a card that is no form, so no other is replaced: its action takes the focus at once. */
  opensOnAction = false,
): {
  readonly action: React.RefObject<HTMLButtonElement | null>;
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
} => {
  const action = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(card);
  const retried = useRef(false);
  useEffect(() => {
    if (opensOnAction) action.current?.focus();
  }, [opensOnAction]);
  useEffect(() => {
    if (card === 'failed') retried.current = true;
    if (shown.current === card) return;
    shown.current = card;
    if (card !== 'ready') action.current?.focus();
    else if (retried.current) heading.current?.focus();
  }, [card]);
  return { action, heading };
};
