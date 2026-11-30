/**
 * The Projects screens' toast (approved design, 2026-11-30): the shared toast store in its `work` look — dark, bottom
 * centre, at most three — with the design's lead (a glyph, or a person's face for "changed by"), a quieter second line and
 * one action. An error leads with the alert glyph in red and is said at once.
 */
import { useToast } from '../../../ui/toast';
import { Face } from './face';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export interface WorkToastInput {
  readonly message: string;
  readonly detail?: string;
  /** The glyph at its start (check after a change, eye after following…); an error's is always the alert. */
  readonly glyph?: WorkGlyphName;
  /** A person at its start in place of a glyph: who changed what you were editing. */
  readonly face?: { readonly name: string; readonly username: string };
  readonly tone?: 'info' | 'error';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number;
  /** A toast of the same tag replaces the one before rather than piling up. */
  readonly tag?: string;
}

export interface WorkToast {
  readonly show: (input: WorkToastInput) => number;
  readonly dismiss: (id: number) => void;
}

export const useWorkToast = (): WorkToast => {
  const { show, dismiss } = useToast();
  return {
    dismiss,
    show: ({ face, glyph, tone, ...input }): number => {
      const lead =
        face !== undefined ? (
          <Face name={face.name} username={face.username} size="sm" />
        ) : tone === 'error' ? (
          <WorkGlyph name="alert" />
        ) : glyph === undefined ? undefined : (
          <WorkGlyph name={glyph} />
        );
      return show({
        look: 'work',
        ...(lead === undefined ? {} : { lead }),
        ...(tone === undefined ? {} : { tone }),
        ...input,
      });
    },
  };
};
