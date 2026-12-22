/**
 * The field dialog's code, in a chunk of its own (D-457, D-443): fetched when the "+" that opens it is pointed at or focused, and
 * again, if that failed, when a kind is chosen, so the List's first open never carries it.
 */
import { preloadable } from '../parts/preloadable';
import type { FieldDialogProps } from './field-dialog';

export const fieldDialogChunk = preloadable<FieldDialogProps>(() => import('./field-dialog'));
