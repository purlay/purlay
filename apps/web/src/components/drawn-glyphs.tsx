/**
 * The approved Projects design's own line glyphs for the left menu (2026-11-30): the rail's doors and places are drawn
 * exactly as the design draws them, so they are paths here and not the icon set's look-alikes. The rail's six and the glyphs a
 * sidebar level declares (`modules/navigation.ts`: a page's, the back row's, the switcher's) live in the shell, which draws every
 * module's sidebar; the rest of the Projects screens' glyphs load with their module (`features/projects/parts/work-glyph`).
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
  // Projects' places on the rail (D-437, D-438), which its sidebar's pages drew before.
  overview: (
    <>
      <path d="M5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M15 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M5 13.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M15 13.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" />
    </>
  ),
  person: (
    <>
      <path d="M8.5 8.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  tray: (
    <path d="M4 8h16M4 8v10.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V8M4 8l2-4h12l2 4" />
  ),
  // Fikirler (D-451): a bulb, as the approved design draws it.
  idea: (
    <>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 22h4" />
    </>
  ),
} as const;

export type RailGlyphName = keyof typeof RAIL_GLYPHS;

/** The glyphs of the sidebar (left menu v1): what a module's declaration may name, and the shell's own frame. */
export const NAV_GLYPHS = {
  overview: RAIL_GLYPHS.overview,
  person: RAIL_GLYPHS.person,
  tray: RAIL_GLYPHS.tray,
  list: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="M3.7 6a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0Z" />
      <path d="M3.7 12a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0Z" />
      <path d="M3.7 18a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0Z" />
    </>
  ),
  board: (
    <>
      <path d="M5 4h2a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1 -1.5 1.5h-2a1.5 1.5 0 0 1 -1.5 -1.5v-13a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M12 4h2a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1 -1.5 1.5h-2a1.5 1.5 0 0 1 -1.5 -1.5v-8a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M19 4h0a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-0a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  selector: <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />,
  sidebar: (
    <>
      <path d="M6 4.5h12a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1 -2.5 2.5h-12a2.5 2.5 0 0 1 -2.5 -2.5v-10a2.5 2.5 0 0 1 2.5 -2.5Z" />
      <path d="M9.5 4.5v15" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  search: RAIL_GLYPHS.search,
} as const;

export type NavGlyphName = keyof typeof NAV_GLYPHS;

/** The design's sidebar sizes: 12 (a folded section's chevron, a 2px line) and 16 (a row's; the design's 14 is on the scale's 16, D-387 step 5), all a 1.75 line. */
const NAV_SIZE = {
  xs: 'size-icon-sm work-icon-stroke-sm',
  sm: 'size-icon-compact work-icon-stroke',
  md: 'size-icon-md work-icon-stroke',
} as const;

/** A sidebar glyph, decorative: the row's words say what it is. */
export const NavGlyph = ({
  name,
  size = 'md',
  className,
  style,
}: {
  readonly name: NavGlyphName;
  readonly size?: keyof typeof NAV_SIZE;
  readonly className?: string;
  readonly style?: React.CSSProperties;
}): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    {...(style === undefined ? {} : { style })}
    className={cn('shrink-0 fill-none stroke-current', NAV_SIZE[size], className)}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {NAV_GLYPHS[name]}
  </svg>
);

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
