/** The label dialog's code, in a chunk of its own as the field dialog's is (`field-chunks.ts`): the first open never carries it. */
import { preloadable } from '../parts/preloadable';
import type { LabelDialogProps } from './label-dialog';

export const labelDialogChunk = preloadable<LabelDialogProps>(() => import('./label-dialog'));
