/**
 * A board icon that answers the pointer (UI-C): its glyph grows a step under it, on the hover's time, and holds still for who
 * asked for less motion. The press is the house one (`press-icon`, the button's own); the fill and the ring are untouched.
 * The 110% is a step of Tailwind's scale, not a length or a colour, which the token vocabulary does not hold yet: named here, in
 * one place, until the shared motion tokens take a hover scale (asked of UI-A).
 */
export const livelyIconClasses =
  'motion-safe:[&_svg]:transition-transform motion-safe:[&_svg]:duration-hover motion-safe:[&_svg]:ease-standard motion-safe:hover:[&_svg]:scale-110';
