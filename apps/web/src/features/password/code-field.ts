/** What every field for a code of the second step takes, and what is sent of it (D-236, D-504, D-507). */

/** Six digits, or a backup code, with room for the spaces some apps show and a paste carries. */
export const CODE_FIELD_MAX = 32;

/** As it is sent: the spaces, which are never part of a code, taken out. */
export const withoutSpaces = (code: string): string => code.replace(/\s+/g, '');
