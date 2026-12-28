/**
 * Makes an API whose documents carry no `Cross-Origin-Opener-Policy`, for the browser tests' WebKit alone (D-513, #1368): with
 * the header that engine sometimes cancels a page's first load and says nothing. Loaded before the entry point
 * (`bun --preload`), so no switch for it exists in the product.
 */
import { DOCUMENT_HEADERS } from '../ingress/http/edge';

const HEADER = 'cross-origin-opener-policy';
// A header that got another name would stay on in silence.
if (!(HEADER in DOCUMENT_HEADERS)) throw new Error(`the document has no ${HEADER} to leave out`);
Reflect.deleteProperty(DOCUMENT_HEADERS, HEADER);
