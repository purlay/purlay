/** Every refusal a directory is told, made here in the words of its protocol. */
import { APIError } from 'better-auth/api';
import { AppError } from '../../../platform/errors';

/** The body of every refusal a directory is told, in its protocol's own shape (RFC 7644 §3.12). */
const scimError = (
  status: number,
  detail: string,
  scimType?: 'invalidValue' | 'uniqueness',
): Readonly<Record<string, unknown>> => ({
  schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
  status: String(status),
  ...(scimType === undefined ? {} : { scimType }),
  detail,
});
export const forbidden = (): APIError =>
  new APIError('FORBIDDEN', scimError(403, 'An exact authorized directory identity is required.'));
/** A suspension has no end anybody knows: a directory that honours this does not ask every few seconds meanwhile. */
const CLOSED_RETRY_AFTER_SECONDS = 3600;
/**
 * A suspended workspace is answered as busy, to a read as to a change (D-569): a directory asks again after a 503, where a
 * refusal for good would leave open what it meant to close once the suspension is lifted.
 */
export const workspaceClosed = (): APIError =>
  new APIError(503, scimError(503, 'The workspace cannot be reached right now. Try again later.'), {
    'Retry-After': String(CLOSED_RETRY_AFTER_SECONDS),
  });
/** A person the directory asks for who cannot be added, in the protocol's own kinds of refusal. */
export const cannotBeAdded = (
  status: 400 | 409,
  scimType: 'invalidValue' | 'uniqueness',
  detail: string,
): APIError => new APIError(status, scimError(status, detail, scimType));
/** A refusal of ours, as the body a directory reads. */
const refusalBody = (error: AppError): Readonly<Record<string, unknown>> =>
  scimError(error.status, error.body.message, error.status === 400 ? 'invalidValue' : undefined);
/** What a directory is told of a change that failed, in the words of its protocol. */
export const directoryRefusal = (error: unknown): Response => {
  const status = error instanceof AppError ? error.status : 500;
  return Response.json(
    error instanceof AppError
      ? refusalBody(error)
      : scimError(status, 'The directory operation could not be completed.'),
    { status, headers: { 'content-type': 'application/scim+json' } },
  );
};
/**
 * The same of a refusal made inside the library's handler: it answers `500` for every error of ours
 * that is not one of its protocol's.
 */
export const inProtocolWords = (error: unknown): never => {
  if (error instanceof AppError) throw new APIError(error.status, refusalBody(error));
  throw error;
};
