/** What an authenticator app does, for the specs of two-step verification (D-236): the code of a key, now or a few periods on. */
import { createHmac } from 'node:crypto';
import { wallClock } from './support';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_MS = 30_000;

/** RFC 6238 from the key as the page shows it (base32, in groups). */
export const codeFor = (shownKey: string, steps = 0): string => {
  const bits = shownKey
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/./g, (letter) => BASE32.indexOf(letter).toString(2).padStart(5, '0'));
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(wallClock().getTime() / PERIOD_MS) + steps));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};
