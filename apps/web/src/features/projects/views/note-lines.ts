/** The lines a List puts under a row for the note that stands on it: a refusal said with why, or a note (`tree-lines.ts`). */
import type { SnapshotItem } from '@purlay/types';
import type { BlockedRefusal, Note, ProjectWork } from './project-views';

export interface RefusalLine {
  readonly kind: 'refusal';
  readonly key: string;
  /** The item refused: a stage whose close was, or an item whose finish waits on open work (G2 design §3.1). */
  readonly stage: SnapshotItem;
  readonly words: string;
  readonly more: string | undefined;
  readonly blocked?: BlockedRefusal | undefined;
  /** A run's toast has said it: the line is read where it stands, not announced (`Note`). */
  readonly said?: boolean | undefined;
}

/**
 * The note line under an item (D-458): a same-field conflict of a cell's save (spec §7.4), or another person's change to
 * other fields said meanwhile, which the List says here instead of beside the title (#2026).
 */
export interface NoteLine {
  readonly kind: 'note';
  readonly key: string;
  readonly item: SnapshotItem;
  readonly words: string;
  readonly conflict?: Note['conflict'];
}

const NOTE_LINE = 'note:';

/** A note line's key: its item's, so a new note of the same item reuses the line (D-458). */
export const noteLineKey = (itemId: string): string => `${NOTE_LINE}${itemId}`;

/** A refusal line's key: its item's. */
export const refusalLineKey = (itemId: string): string => `refusal:${itemId}`;

/** Whether a line's key is a note line's. */
export const isNoteLineKey = (key: string): boolean => key.startsWith(NOTE_LINE);

/**
 * Of the lines' keys a List has measured, those of note lines whose note is gone (answered, dismissed, cleared by another
 * view): their heights are let go with them, so they do not pile up (D-458). Every other key is left alone.
 */
export const goneNoteKeys = (
  keys: Iterable<string>,
  notes: ProjectWork['notes'],
): readonly string[] =>
  [...keys].filter((key) => isNoteLineKey(key) && !notes.has(key.slice(NOTE_LINE.length)));

/** A stage's line under its heading, while a refusal of it stands (G0a B2): a close refused, said with why. */
export const stageRefusalOf = (note: Note | undefined, stage: SnapshotItem): RefusalLine | null =>
  note?.refused === true
    ? {
        kind: 'refusal',
        key: refusalLineKey(stage.id),
        stage,
        words: note.words,
        more: note.more,
        blocked: note.blocked,
        said: note.said,
      }
    : null;

/**
 * The line under an item, while its note stands: a finish refused over open blockers (G2 design §3.1); else a cell's save
 * another person's write of the same field beat (spec §7.4), or another person's change said meanwhile (D-458). A refusal of
 * any other kind is said beside the title.
 */
export const noteLineOf = (
  note: Note | undefined,
  item: SnapshotItem,
): RefusalLine | NoteLine | null => {
  if (note === undefined) return null;
  if (note.blocked !== undefined)
    return {
      kind: 'refusal',
      key: refusalLineKey(item.id),
      stage: item,
      words: note.words,
      more: note.more,
      blocked: note.blocked,
    };
  if (note.refused && note.conflict === undefined) return null;
  return {
    kind: 'note',
    key: noteLineKey(item.id),
    item,
    words: note.words,
    conflict: note.conflict,
  };
};
