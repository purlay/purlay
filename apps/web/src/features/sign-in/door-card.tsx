/**
 * The two cards of the screens outside the app — sign-in, sign-up, a sign-in link, an invitation, the native
 * hand-off, the admission and a letter's stop link — said once, so none of them is a different width, corner or
 * padding of the same card.
 *
 * - `DoorCard` is a card with something to do in it: the mark, a heading, and a form or a choice, centred.
 * - `DoorMark` is what a card that has just done something shows above its sentence: a tile that settles in.
 * - `DoorNotice` is a card that only says something — a link that does not open, a step that is done — and offers
 *   the way on: the notice the rest of the product uses (`ui/notice`), framed, with its glyph and no mark, since
 *   a mark above a glyph is two pictures for one sentence.
 */
import { useEffect, useState } from 'react';
import { Icon, type GlyphName } from '../../components/icon';
import { cn } from '../../ui/cn';
import { movementClass } from '../../ui/motion';
import { Notice } from '../../ui/notice';
import { useReducedMotion } from '../../ui/reduced-motion';
import { StandaloneCard, StandaloneScreen } from '../shell/standalone';

/**
 * A card that is one of several in turn: `view` names the one showing, and when it changes the new one steps in —
 * from the right going on, from the left going `back` — as the setup's steps do (UX §11). The card a person arrives
 * on does not move: a screen that animated on every visit would be a screen that was slow.
 */
export const DoorCard = ({
  children,
  view = '',
  back = false,
}: {
  readonly children: React.ReactNode;
  readonly view?: string;
  readonly back?: boolean;
}): React.JSX.Element => {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    setEntered(true);
  }, []);
  return (
    <StandaloneScreen>
      <section className="flex w-full max-w-dialog flex-col items-center rounded-overlay border-hairline border-border-subtle bg-surface-100 px-10 py-12 text-center shadow-float max-narrow:px-6 max-narrow:py-8">
        <DoorStep key={view} animate={entered} back={back}>
          {children}
        </DoorStep>
      </section>
    </StandaloneScreen>
  );
};

/** What one view of a card holds; whether it steps in is settled when it is drawn, and never changes after. */
const DoorStep = ({
  animate,
  back,
  children,
}: {
  readonly animate: boolean;
  readonly back: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const reduced = useReducedMotion();
  const [movement] = useState(() =>
    animate ? movementClass(back ? 'step-back' : 'step-in', reduced) : '',
  );
  return <div className={cn('flex w-full flex-col items-center gap-6', movement)}>{children}</div>;
};

export const DoorNotice = ({
  glyph,
  title,
  body,
  action,
}: {
  readonly glyph: GlyphName;
  readonly title: string;
  readonly body: string;
  readonly action?: React.ReactNode;
}): React.JSX.Element => (
  <StandaloneScreen>
    <StandaloneCard>
      <Notice
        as="h1"
        glyph={glyph}
        title={title}
        body={body}
        {...(action === undefined ? {} : { action })}
      />
    </StandaloneCard>
  </StandaloneScreen>
);

/** The mark of a moment that has passed — a link sent, a password changed: a quiet tile whose glyph settles in. */
export const DoorMark = ({
  glyph,
  tone,
}: {
  readonly glyph: GlyphName;
  readonly tone: 'accent' | 'success';
}): React.JSX.Element => {
  const reduced = useReducedMotion();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-avatar-lg shrink-0 items-center justify-center rounded-pill',
        tone === 'success'
          ? 'bg-success-subtle text-success-text'
          : 'bg-accent-subtle text-accent-text',
        movementClass('mark-settle', reduced),
      )}
    >
      <Icon name={glyph} size="lg" />
    </span>
  );
};
