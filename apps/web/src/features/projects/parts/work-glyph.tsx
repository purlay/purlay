/**
 * The Projects screens' line glyphs, as the approved design draws them (2026-11-30): one 24-unit box, a 1.75 stroke (2 at
 * the smallest size), round ends, the current colour. They load with the module; the rail's six are in the shell
 * (`components/drawn-glyphs`).
 */
import { NAV_GLYPHS, RAIL_GLYPHS } from '../../../components/drawn-glyphs';
import { cn } from '../../../ui/cn';

const GLYPHS = {
  ...RAIL_GLYPHS,
  ...NAV_GLYPHS,
  mentions: (
    <>
      <path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" />
      <path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1" />
    </>
  ),
  'chevron-up': <path d="m6 15 6-6 6 6" />,
  // The Calendar's previous and next (D-406).
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  // A Board column's Colour (D-392): a painter's palette.
  palette: (
    <>
      <path d="M12 21a9 9 0 1 1 9-9c0 2.2-1.8 3.5-4 3.5h-1.8a1.7 1.7 0 0 0-1.3 2.8 1.7 1.7 0 0 1-1.3 2.7Z" />
      <path d="M7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01" />
    </>
  ),
  // My work (D-386): Do today's sun, and Move to's arrow into a bar.
  sun: (
    <>
      <path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  move: <path d="M4 12h13M13 7l5 5-5 5M21 5v14" />,
  // Fikirler's review (D-450 §5): a list being ticked off, one line at a time.
  review: <path d="m3 7 2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8" />,
  // A label (D-439): a tag with its hole, as the Group menu's Label and More filters' Labels draw it.
  tag: (
    <>
      <path d="M3 12.6V4.5A1.5 1.5 0 0 1 4.5 3h8.1a1.5 1.5 0 0 1 1.06.44l6.9 6.9a1.5 1.5 0 0 1 0 2.12l-8.1 8.1a1.5 1.5 0 0 1-2.12 0l-6.9-6.9A1.5 1.5 0 0 1 3 12.6Z" />
      <path d="M8 8h.01" />
    </>
  ),
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  sort: <path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5" />,
  group: (
    <>
      <path d="M5 4h14a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1 -1.5 1.5h-14a1.5 1.5 0 0 1 -1.5 -1.5v-3a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M5 14h14a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1 -1.5 1.5h-14a1.5 1.5 0 0 1 -1.5 -1.5v-3a1.5 1.5 0 0 1 1.5 -1.5Z" />
    </>
  ),
  density: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  // The List's two airier densities (spec §3.3): three lines for Comfortable, two for Spacious.
  'density-medium': <path d="M4 6h16M4 12h16M4 18h16" />,
  'density-spacious': <path d="M4 7h16M4 17h16" />,
  // A table's frame and its column rules: the List's Fields (D-433).
  columns: (
    <>
      <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1 -1.5 1.5h-14a1.5 1.5 0 0 1 -1.5 -1.5v-12a1.5 1.5 0 0 1 1.5 -1.5Z" />
      <path d="M9.5 4.5v15M15 4.5v15" />
    </>
  ),
  timeline: (
    <>
      <path d="M4 6h9M8 12h10M6 18h7" />
      <path d="M4 3v18" opacity=".5" />
    </>
  ),
  // The Timeline's No dates (D-398): a tray, where the items wait for a day.
  tray: (
    <>
      <path d="M3.75 14.25 6 5.25h12l2.25 9v4.5a1.5 1.5 0 0 1 -1.5 1.5h-13.5a1.5 1.5 0 0 1 -1.5 -1.5Z" />
      <path d="M3.75 14.25h4.5l1.5 2.25h4.5l1.5 -2.25h4.5" />
    </>
  ),
  calendar: (
    <>
      <path d="M5.5 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1 -2 2h-13a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2Z" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  lock: (
    <>
      <path d="M7 10.5h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2Z" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  // An arrow into a bar: what this item holds back (G2's Blocks chip).
  blocks: (
    <>
      <path d="M3.5 12h11" />
      <path d="M10.5 7.5 15 12l-4.5 4.5" />
      <path d="M19.5 5.5v13" />
    </>
  ),
  more: (
    <>
      <path d="M4.3 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z" fill="currentColor" />
      <path d="M10.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z" fill="currentColor" />
      <path d="M17.3 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z" fill="currentColor" />
    </>
  ),
  clock: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0Z" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <path d="M9.2 12a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0Z" />
    </>
  ),
  flag: <path d="M5.5 21V4.5M5.5 4.5h11l-2 4 2 4h-11" />,
  // Fikirler (D-450): a bug, the sources of a capture, and Hayır.
  bug: (
    <>
      <path d="M9 7.1v-1a3 3 0 1 1 6 0v1" />
      <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6Z" />
      <path d="M12 20v-9M6 13H2.5M21.5 13H18M6.5 9C4.6 8.8 3 7.1 3 5M21 5c0 2.1-1.6 3.8-3.5 4M3 21c0-2.1 1.7-3.9 3.8-4M17.2 17c2.1.1 3.8 1.9 3.8 4" />
    </>
  ),
  phone: (
    <>
      <path d="M7 2.5h10a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z" />
      <path d="M12 18h.01" />
    </>
  ),
  monitor: (
    <>
      <path d="M4 3.5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z" />
      <path d="M8 21h8M12 16.5V21" />
    </>
  ),
  ban: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0Z" />
      <path d="m6 6 12 12" />
    </>
  ),
  terminal: <path d="m5 7 5 5-5 5M12 18h7" />,
  /** Fikirler's groups: Yeni a small ring, Değerlendiriliyor a rising line. */
  dot: <path d="M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z" />,
  trend: <path d="M4 4v16h16M8 15l3-4 3 2 5-6" />,
  copy: (
    <>
      <path d="M10 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2Z" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </>
  ),
  // A copy of an item (D-526): Copy's two sheets, with the plus of what is made.
  duplicate: (
    <>
      <path d="M10 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2Z" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8M14 11.5v5M11.5 14h5" />
    </>
  ),
  // A git branch (D-524): the trunk with its two ends, and the one that leaves it.
  branch: (
    <>
      <path d="M6.5 8.5v7M17.5 10.5v.5a3 3 0 0 1 -3 3h-5a3 3 0 0 0 -3 1.5" />
      <path d="M4 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0ZM4 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0ZM15 8a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z" />
    </>
  ),
  // An item template (D-516): a sheet with its corner turned, and the plus of what is made from it.
  template: (
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5 -1.5V8.5Z" />
      <path d="M13.5 3.5v5h5M12 11.5v5M9.5 14h5" />
    </>
  ),
  // The Overview's Export (approved design v1.7): out of the box, never Copy's two sheets.
  export: (
    <>
      <path d="M12 14V3M7.5 7.5 12 3l4.5 4.5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7" />
    </>
  ),
  print: (
    <>
      <path d="M7 9V4h10v5" />
      <path d="M5.5 9h13a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-13a2 2 0 0 1 -2 -2v-4a2 2 0 0 1 2 -2Z" />
      <path d="M7 14h10v6H7z" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.8l2 2h7.2A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10Z" />
      <path d="M8 11v5.5M12 11v3M16 11v4.2" />
    </>
  ),
  bookmark: <path d="M6.5 4h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4V5a1 1 0 0 1 1-1Z" />,
  info: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0Z" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
  'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  minus: <path d="M6 12h12" />,
  'eye-off': (
    <>
      <path d="M3 3l18 18M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1" />
      <path d="M9.9 10a2.8 2.8 0 0 0 4 4" />
    </>
  ),
  task: (
    <>
      <path d="M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4h-8a4 4 0 0 1 -4 -4v-8a4 4 0 0 1 4 -4Z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  sub: (
    <>
      <path d="M6 4v8a3 3 0 0 0 3 3h9" />
      <path d="m15 11.5 3.5 3.5-3.5 3.5" />
    </>
  ),
  comment: (
    <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z" />
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  archive: (
    <>
      <path d="M4.5 4.5h15a1 1 0 0 1 1 1v2.5a1 1 0 0 1 -1 1h-15a1 1 0 0 1 -1 -1v-2.5a1 1 0 0 1 1 -1Z" />
      <path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 4.3 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4M12 17h.01" />
    </>
  ),
  /** An action button's waiting ring: three quarters of a circle, turned by its button while it waits (`action-spin`). */
  waiting: <path d="M12 4a8 8 0 1 1-8 8" />,
  /** "Created"'s tick, one unit long so it can draw itself in (`action-tick`). */
  drawn: <path d="m5 12.5 4.5 4.5L19 7.5" pathLength={1} className="action-tick" />,
  /** An item that repeats (D-521): two arrows that follow each other round, apart from `refresh`, which tries again. */
  repeat: (
    <>
      <path d="m16.5 3.5 3 3-3 3M19.5 6.5H8A3.5 3.5 0 0 0 4.5 10v1.5" />
      <path d="m7.5 20.5-3-3 3-3M4.5 17.5H16a3.5 3.5 0 0 0 3.5-3.5v-1.5" />
    </>
  ),
  /** A reminder of one's own (D-522): an alarm clock, as chat's reminders have it, apart from `clock`, a time worked. */
  reminder: (
    <>
      <path d="M5 13a7 7 0 1 0 14 0a7 7 0 1 0 -14 0Z" />
      <path d="M12 9.5V13l2 1.5" />
      <path d="M3 6.5 6 4M21 6.5 18 4" />
    </>
  ),
  pause: <path d="M9 6v12M15 6v12" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.3-4.3L4 9" />
      <path d="M4 4v5h5" />
      <path d="M4 13a8 8 0 0 0 14.3 4.3L20 15" />
      <path d="M20 20v-5h-5" />
    </>
  ),
  user: (
    <>
      <path d="M8.5 8.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  // A view shared with the project, and Reset of a changed view (views v1, 2026-12-04).
  people: (
    <>
      <path d="M5.8 9a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0Z" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 6.2a3 3 0 0 1 0 5.6M17 14.4A5 5 0 0 1 20.5 19" />
    </>
  ),
  reset: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
      <path d="M4 4v4.5h4.5" />
    </>
  ),
  edit: (
    <path d="M14.5 5.5 18.5 9.5M4 20l1-4.5L15.8 4.7a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19 4 20Z" />
  ),
  trash: (
    <path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l1 12.5A1.5 1.5 0 0 0 9 21h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7" />
  ),
  'arrow-right': <path d="M5 12h14M13 6l6 6-6 6" />,
  'arrow-left': <path d="M19 12H5M11 6l-6 6 6 6" />,
  // A view's menu (views v1): a standard view, a person's default.
  layers: (
    <>
      <path d="m12 4 8 4-8 4-8-4 8-4Z" />
      <path d="m4 12 8 4 8-4M4 16l8 4 8-4" />
    </>
  ),
  home: <path d="M4 11 12 4.5l8 6.5v8a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1v-8Z" />,
  hash: <path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" />,
  signal: <path d="M6 19v-4M12 19V10M18 19V5" />,
  // The List's column heads (D-458): Item's text, Status's ring around its state.
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  status: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0Z" strokeDasharray="3 3" />
      <path d="M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z" />
    </>
  ),
  // A project field's kind, on its column's head and in the kind menu (D-457).
  'field-select': (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0Z" />
      <path d="m8.5 10.5 3.5 3.5 3.5-3.5" />
    </>
  ),
  'field-multi': (
    <>
      <path d="M10 7h10M10 12h10M10 17h10" />
      <path d="m3.5 7 1.5 1.5L7.5 6M3.5 12l1.5 1.5L7.5 11" />
      <path d="M4.5 17h2" />
    </>
  ),
  'field-percent': (
    <>
      <path d="M18.5 5.5l-13 13" />
      <path d="M5 7.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0ZM14 16.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z" />
    </>
  ),
  'field-currency': (
    <>
      <path d="M4 6.5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" />
      <path d="M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z" />
    </>
  ),
  'field-check': (
    <>
      <path d="M6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5Z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  'field-text': <path d="M5 6.5h14M5 12h14M5 17.5h9" />,
  grip: (
    <>
      <path d="M8 6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
      <path d="M14 6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
      <path d="M8 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
      <path d="M14 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
      <path d="M8 18a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
      <path d="M14 18a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="currentColor" />
    </>
  ),
} as const;

export type WorkGlyphName = keyof typeof GLYPHS;

/** The design's sizes: 12 (`i-xs`, a 2px line), 16 (`i-sm`, the design's 14 on the scale, D-387 step 5), 16 (`i`), 20 (`i-lg`), all a 1.75 line, a step firmer than chat's (polish v5.2). */
const SIZE = {
  xs: 'size-icon-sm work-icon-stroke-sm',
  sm: 'size-icon-compact work-icon-stroke',
  md: 'size-icon-md work-icon-stroke',
  lg: 'size-icon-lg work-icon-stroke',
  /** A List column head's type, beside its 12 px word: the approved 14, under the 16 the rest of the scale folds it to (D-458). */
  head: 'size-3-5 work-icon-stroke',
  /** The art of an empty or failed state: 24px, a lighter line. */
  xl: 'size-6 glyph-light',
} as const;

type WorkGlyphSize = keyof typeof SIZE;

interface WorkGlyphProps {
  readonly name: WorkGlyphName;
  readonly size?: WorkGlyphSize;
  /** Given only when the glyph stands alone and must say what it is. */
  readonly label?: string;
  readonly className?: string;
  /** A chevron folded shut: turned a quarter back, as the design's closed sections are. */
  readonly turned?: boolean;
}

/** A quarter turn back, written once: a closed section's chevron (the design's `rotate(-90deg)`). */
const TURNED = { rotate: '-90deg' } as const;

export const WorkGlyph = ({
  name,
  size = 'md',
  label,
  className,
  turned = false,
}: WorkGlyphProps): React.JSX.Element => (
  <svg
    {...(turned ? { style: TURNED } : {})}
    viewBox="0 0 24 24"
    focusable="false"
    {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    className={cn('shrink-0 fill-none stroke-current', SIZE[size], className)}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {GLYPHS[name]}
  </svg>
);
