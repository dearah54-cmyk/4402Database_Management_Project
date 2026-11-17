// API keys. We show a new key once and keep only its hash (the api_key table), so a leaked
// database does not leak working keys.

import { createHash, randomBytes } from 'node:crypto';

/** The hex SHA-256 of the whole key. A key is long and random, so a plain hash is enough: nobody can guess it, so there is nothing to slow down. */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** A new key: br_ and 32 hex characters. Show `key` to the developer once, then store `hash` and `prefix`. */
export function newApiKey(): { key: string; hash: string; prefix: string } {
  const key = `br_${randomBytes(16).toString('hex')}`;
  return { key, hash: hashApiKey(key), prefix: key.slice(0, 8) };
}
