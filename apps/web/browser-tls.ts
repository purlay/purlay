/**
 * The certificate the browser tests' https origins are served with (`playwright.config.ts` makes it once for the machine):
 * the seeded world's for WebKit, and a fresh server's for a spec that signs in through the page there (`e2e/fresh.ts`).
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TLS_DIR = join(tmpdir(), 'purlay-e2e-tls');
export const TLS_CERT = join(TLS_DIR, 'localhost.crt');
export const TLS_KEY = join(TLS_DIR, 'localhost.key');
