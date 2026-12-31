/** A menu item's words (`work-menu.tsx`): one line, a second under it, or a name that goes on; what stands at their end; their height. */
import { useId } from 'react';
import { cn } from '../../../ui/cn';

/** One line: 32 tall, 44 in a narrow window and wherever the pointer is a finger (#2535). */
export const ONE_LINE = 'h-control max-narrow:h-touch coarse:h-touch';
/** Two lines, the words and a second line under them: as tall as they are, 44 with their 4 above and below. */
const TWO_LINES = 'py-1';
/** Words a person wrote, as long as they are: one line as tall as every other row, and a second when they need it. */
const WRAPS = 'min-h-control py-1 max-narrow:min-h-touch coarse:min-h-touch';

export interface ItemWords {
  /** A second line under the words: what it does, or how it stands (a sort's direction, drawn with its arrow). */
  readonly description?: React.ReactNode;
  /** A few quiet words at its end, whole however long its own words are: how much a template makes. */
  readonly trail?: string | undefined;
  /** Its words go on to a second line rather than being cut: a name a person wrote, told apart by its end. */
  readonly wraps?: boolean | undefined;
}

/**
 * A few quiet words at an item's end, said after its name (`aria-describedby`), never in it: whole however long its own are, or
 * giving way to them (`gives`) where they are what a person wrote, a field's name.
 */
const MenuTrail = ({
  id,
  gives = false,
  children,
}: {
  readonly id: string;
  readonly gives?: boolean;
  readonly children: string;
}): React.JSX.Element => (
  <span
    id={id}
    aria-hidden="true"
    className={cn(
      'ml-auto pl-2 text-meta text-ink-tertiary tabular-nums',
      gives ? 'min-w-0 truncate' : 'shrink-0',
    )}
  >
    {children}
  </span>
);

/** A submenu's words: its label and what is set there, one of the two cut where both do not fit. */
export const SubWords = ({
  label,
  trail,
  trailId,
  trailGives,
}: {
  readonly label: string;
  readonly trail: string | undefined;
  readonly trailId: string;
  readonly trailGives: boolean;
}): React.JSX.Element => (
  <>
    <span className={trailGives ? 'shrink-0' : 'min-w-0 flex-1 truncate'}>{label}</span>
    {trail === undefined ? null : (
      <MenuTrail id={trailId} gives={trailGives}>
        {trail}
      </MenuTrail>
    )}
  </>
);

/**
 * An item's words and, under them, its second line. The words alone are its name (its content, everything else hidden): the
 * line and the trail are said after it as its description, never run into it. Never an `aria-labelledby` at the words: axe
 * holds a name given that way to every word drawn, the key at the item's end too (WCAG 2.5.3).
 */
export const useWords = (
  children: React.ReactNode,
  { description, trail, wraps = false }: ItemWords,
): {
  readonly aria: { readonly 'aria-describedby'?: string };
  readonly height: string;
  readonly words: React.JSX.Element;
} => {
  const id = useId();
  const lineId = `${id}-line`;
  const trailId = `${id}-trail`;
  const said = [
    ...(description === undefined ? [] : [lineId]),
    ...(trail === undefined ? [] : [trailId]),
  ];
  return {
    aria: said.length === 0 ? {} : { 'aria-describedby': said.join(' ') },
    height: wraps ? WRAPS : description === undefined ? ONE_LINE : TWO_LINES,
    words: (
      <>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={wraps ? 'line-clamp-2 wrap-anywhere' : 'truncate'}
            {...(wraps && typeof children === 'string' ? { title: children } : {})}
          >
            {children}
          </span>
          {description === undefined ? null : (
            // Out of the item's name, which is its first line, and read as its description through `aria-describedby`, which
            // reads a hidden element: said once, after the name.
            <span
              id={lineId}
              aria-hidden="true"
              className="text-pill-small font-normal text-ink-tertiary"
            >
              {description}
            </span>
          )}
        </span>
        {trail === undefined ? null : <MenuTrail id={trailId}>{trail}</MenuTrail>}
      </>
    ),
  };
};
