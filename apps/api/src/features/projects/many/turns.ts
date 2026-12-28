/**
 * Whose turn it is to be judged in a request of many. Each is judged in the order asked, and one refused for how something else
 * stands has another turn once that stands otherwise: in the same pass when it comes after the one that changed it, else in the
 * next. That is the outcome of judging every one again in pass after pass, at the cost of those only that something happened to.
 *
 * What something is, an item or the room in a status, is a key the judge names; nothing here knows what it means. Pure.
 */

/** What one refused waits on now: a key for each thing that may make it right, none when nothing can; `null` when it stands no more. */
export type WaitsOn = () => readonly string[] | null;

/** Of a refusal that nothing in the request makes right. */
export const ON_NOTHING: WaitsOn = () => [];

/** What a turn came to: refused for now, or done with, and then what stands otherwise since. */
export type Turn =
  | { readonly waitsOn: WaitsOn }
  | { readonly waitsOn?: never; readonly happened: readonly string[] };

const ITS_TURN: WaitsOn = () => null;

/**
 * Gives every place its turns. The places come in tiers, each asked once nothing before it goes any further. In the end every one
 * still refused is judged once more, so what it is told is how the others stand then.
 */
export const inTurns = (
  tiers: readonly (readonly number[])[],
  judge: (place: number) => Turn,
): void => {
  const places = tiers.flat().toSorted((a, b) => a - b);
  const waiting = new Map<number, WaitsOn>();
  const keysOf = new Map<number, readonly string[]>();
  const listening = new Map<string, Set<number>>();
  let current = -1;
  let due = new Set<number>();
  let dueNext = new Set<number>();

  const listen = (place: number, keys: readonly string[]): void => {
    keysOf.set(place, keys);
    for (const key of keys) {
      const others = listening.get(key);
      if (others === undefined) listening.set(key, new Set([place]));
      else others.add(place);
    }
  };
  const stopListening = (place: number): void => {
    for (const key of keysOf.get(place) ?? []) listening.get(key)?.delete(place);
    keysOf.delete(place);
  };
  /** Judges the one at the place; whether it is done with. */
  const judged = (place: number): boolean => {
    current = place;
    stopListening(place);
    const turn = judge(place);
    if (turn.waitsOn !== undefined) {
      waiting.set(place, turn.waitsOn);
      listen(place, turn.waitsOn() ?? []);
      return false;
    }
    waiting.delete(place);
    for (const key of turn.happened)
      for (const other of [...(listening.get(key) ?? [])]) {
        stopListening(other);
        (other > current ? due : dueNext).add(other);
      }
    return true;
  };
  const passes = (): void => {
    while (due.size + dueNext.size > 0) {
      for (const place of places) {
        if (due.size === 0) break;
        if (!due.delete(place)) continue;
        // What woke it may not be all it waits on, or another took the room first.
        const keys = waiting.get(place)?.();
        if (keys === null) judged(place);
        else if (keys !== undefined) listen(place, keys);
      }
      [due, dueNext] = [dueNext, due];
    }
  };

  for (const tier of tiers) {
    for (const place of tier) {
      waiting.set(place, ITS_TURN);
      due.add(place);
    }
    passes();
  }
  for (let went = true; went;) {
    went = false;
    for (const place of places) if (waiting.has(place)) went = judged(place) || went;
    passes();
  }
};
