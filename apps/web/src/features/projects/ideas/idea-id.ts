import { messageId } from '@purlay/types';
import { systemClock } from '../../../system-clock';

/** A new id for what the client makes (an idea, a note): a UUIDv7, as every id a client mints (D-8). */
export const newIdeaId = (): string => messageId(systemClock.now());
