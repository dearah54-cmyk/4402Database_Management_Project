import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashApiKey, newApiKey } from '../src/keys.ts';

test('a new key is br_ and 32 hex characters, with its hash and first 8 characters', () => {
  const { key, hash, prefix } = newApiKey();
  assert.match(key, /^br_[0-9a-f]{32}$/);
  assert.equal(hash, hashApiKey(key));
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(prefix, key.slice(0, 8));
  assert.notEqual(newApiKey().key, key, 'every key is different');
});

test('the hash is the hex SHA-256 of the whole key', () => {
  // The well-known SHA-256 of "abc".
  assert.equal(
    hashApiKey('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.notEqual(hashApiKey('br_a'), hashApiKey('br_b'));
});
