/**
 * Whether a pointer's move is its own. WebKit reports a move for what scrolls under a pointer nobody has touched, at the place
 * it already stood: a list walked by its arrows would take the row that came under it, and Enter pick that one (#2480).
 *
 * The place is noted for the whole page, from the moment the application loads: a pointer resting on a list that opens under it
 * was last seen where it pressed, so its first reported move is already told apart.
 */
let last: { readonly x: number; readonly y: number } | null = null;
const unmoved = new WeakSet<Event>();
const noted = new WeakSet<Event>();

const note = (event: PointerEvent): void => {
  if (noted.has(event)) return;
  noted.add(event);
  if (event.type === 'pointermove' && last?.x === event.clientX && last.y === event.clientY)
    unmoved.add(event);
  last = { x: event.clientX, y: event.clientY };
};

/** Starts noting on `target`; the returned function stops it. Captured, so a move is noted before any row hears of it. */
export const trackPointer = (target: Document): (() => void) => {
  last = null;
  const types = ['pointermove', 'pointerdown'] as const;
  for (const type of types) target.addEventListener(type, note, true);
  return () => {
    for (const type of types) target.removeEventListener(type, note, true);
  };
};

/** Asked of a row's own report too, which is noted here where nothing tracks the page: a list mounted alone, as a test does. */
export const pointerMoved = ({ nativeEvent }: { readonly nativeEvent: PointerEvent }): boolean => {
  note(nativeEvent);
  return !unmoved.has(nativeEvent);
};
