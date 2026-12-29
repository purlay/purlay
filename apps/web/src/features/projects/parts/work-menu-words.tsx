/** A menu item's words (`work-menu.tsx`): one line, a second under it, or a name that goes on; what stands at their end; their height. */
import { useId } from 'react';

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
 * An item's words and, under them, its second line. The words alone are its name (its content, the line hidden): the line and
 * the trail are said after it as its description, never run into it.
 */
export const useWords = (
  children: React.ReactNode,
  { description, trail, wraps = false }: ItemWords,
): {
  readonly aria: { readonly 'aria-labelledby'?: string; readonly 'aria-describedby'?: string };
  readonly height: string;
  readonly words: React.JSX.Element;
} => {
  const id = useId();
  const nameId = `${id}-name`;
  const lineId = `${id}-line`;
  const trailId = `${id}-trail`;
  const said = [
    ...(description === undefined ? [] : [lineId]),
    ...(trail === undefined ? [] : [trailId]),
  ];
  return {
    // With more than its words the item is named by its content, which the hidden rest leaves out (a name pointed at by
    // `aria-labelledby` failed axe's visible-words rule), and described by that rest.
    aria:
      said.length === 0 ? { 'aria-labelledby': nameId } : { 'aria-describedby': said.join(' ') },
    height: wraps ? WRAPS : description === undefined ? ONE_LINE : TWO_LINES,
    words: (
      <>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            id={nameId}
            className={wraps ? 'line-clamp-2 wrap-anywhere' : 'truncate'}
            {...(wraps && typeof children === 'string' ? { title: children } : {})}
          >
            {children}
          </span>
          {description === undefined ? null : (
            // Out of the item's name (axe: its visible words must be in its name, which is its first line) and read as its
            // description through `aria-describedby`, which reads a hidden element: said once, after the name.
            <span
              id={lineId}
              aria-hidden="true"
              className="text-pill-small font-normal text-ink-tertiary"
            >
              {description}
            </span>
          )}
        </span>
        {trail === undefined ? null : (
          <span
            id={trailId}
            aria-hidden="true"
            className="ml-auto shrink-0 pl-2 text-meta text-ink-tertiary"
          >
            {trail}
          </span>
        )}
      </>
    ),
  };
};
