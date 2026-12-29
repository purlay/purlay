/**
 * What a socket was told, presence aside. Presence is told in windows (D-136), so where it falls among the other
 * frames is the clock's choice: a test that counts places or lengths among a real socket's frames counts without it.
 */
export const withoutPresence = <Frame extends { readonly event: string }>(
  frames: readonly Frame[],
): Frame[] => frames.filter((frame) => frame.event !== 'PRESENCE');
