/**
 * The approved Projects design's own line glyphs for the left menu (2026-11-30): the rail's doors and places are drawn
 * exactly as the design draws them, so they are paths here and not the icon set's look-alikes. Only the six the rail
 * needs live in the shell; the Projects screens' glyphs load with their module (`features/projects/parts/work-glyph`).
 */
import { cn } from '../ui/cn';

/** Paths in a 24-unit box, stroked with the current colour. */
export const RAIL_GLYPHS = {
  chat: (
    <>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
      <path d="M8.5 11h7M8.5 14.5h4.5" />
    </>
  ),
  projects: (
    <>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.8l2 2h7.2A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10Z" />
      <path d="M8 11v5.5M12 11v3M16 11v4.2" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13.5 5.4 6A2 2 0 0 1 7.3 4.6h9.4A2 2 0 0 1 18.6 6L21 13.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4.5Z" />
      <path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5" />
    </>
  ),
  search: (
    <>
      <path d="M4.5 11a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0Z" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  saved: <path d="M6.5 4h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4V5a1 1 0 0 1 1-1Z" />,
  mentions: (
    <>
      <path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" />
      <path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1" />
    </>
  ),
} as const;

export type RailGlyphName = keyof typeof RAIL_GLYPHS;

/** A drawn glyph at the rail's 20px, decorative: the door's name or the place's tip says what it is. */
export const RailGlyph = ({ name }: { readonly name: RailGlyphName }): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    className={cn('size-icon-lg shrink-0 fill-none stroke-current icon-stroke')}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {RAIL_GLYPHS[name]}
  </svg>
);
