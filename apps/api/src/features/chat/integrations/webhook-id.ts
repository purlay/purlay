/** The id a webhook is made under: the one its page asked with, so that asking again after a lost answer finds it. */
import { AppError } from '../../../platform/errors';

/** As PostgreSQL gives it back, since the id is part of an address and of what a secret is sealed with. */
export const webhookIdFor = (clientRequestId: string | undefined): string =>
  clientRequestId?.toLowerCase() ?? crypto.randomUUID();

/** The same words whoever holds the id and whatever it is of, or an id would tell what is in another workspace (D-33). */
export const webhookIdTaken = (): AppError =>
  new AppError({ code: 'WEBHOOK_ID_CONFLICT', message: 'That id is taken.' });
