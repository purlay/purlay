/**
 * `@purlay/tokens` — the visual vocabulary, as names.
 *
 * The values are CSS (`tokens.css`, `theme.css`), because the browser is what
 * resolves a theme and the stylesheet is what Tailwind reads. What TypeScript needs
 * is the *names*, so that code which must refer to a token — an inline SVG fill, a
 * canvas — is checked by the compiler instead of by luck. The one exception is a
 * length code computes with (`lengthPx`): no theme changes one, so its number is
 * generated beside the names rather than written again by hand (D-387).
 */
import type { TokenName } from './generated/names';

export * from './generated/names';

// The model's shape, for tools that read tokens.json (the generator, the audit and
// whatever the design system's re-sync grows into).
export type {
  ColorSource,
  ColorToken,
  Model,
  Scale,
  TextStyle,
  Theme,
  ThemedToken,
  TypeStep,
  Weight,
} from './model';

/** `var(--surface-100)`: the one way code outside a stylesheet reads a token. */
export const cssVar = (name: TokenName): string => `var(--${name})`;
