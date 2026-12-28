'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { hashPassword, verifyPassword, verifyPasswordCached, PasswordBusyError } = require('../../lib/passwordHash');

// While these run, everything that needs hashing is refused: what still answers did not hash.
async function whileBusy(hash, fn) {
  const checks = Array.from({ length: 20 }, () => verifyPassword(hash, 'x'));
  try {
    await assert.rejects(verifyPassword(hash, 'x'), PasswordBusyError);
    await fn();
  } finally {
    await Promise.all(checks);
  }
}

test('a right password is hashed once, a wrong one every time', async () => {
  const hash = await hashPassword('secret');
  const other = await hashPassword('secret');
  assert.strictEqual(await verifyPasswordCached(hash, 'wrong'), false);
  assert.strictEqual(await verifyPasswordCached(hash, 'secret'), true);
  assert.strictEqual(await verifyPasswordCached(hash, 'wrong'), false);

  await whileBusy(hash, async () => {
    assert.strictEqual(await verifyPasswordCached(hash, 'secret'), true);
    await assert.rejects(verifyPasswordCached(hash, 'wrong'), PasswordBusyError);
    // another bucket with the same password
    await assert.rejects(verifyPasswordCached(other, 'secret'), PasswordBusyError);
  });
});

test('a remembered password expires', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hash = await hashPassword('secret');
  assert.strictEqual(await verifyPasswordCached(hash, 'secret'), true);
  t.mock.timers.tick(10 * 60 * 1000 - 1);
  await whileBusy(hash, async () => assert.strictEqual(await verifyPasswordCached(hash, 'secret'), true));
  t.mock.timers.tick(1);
  await whileBusy(hash, () => assert.rejects(verifyPasswordCached(hash, 'secret'), PasswordBusyError));
  assert.strictEqual(await verifyPasswordCached(hash, 'secret'), true);
});

test('legacy plaintext and missing passwords are compared as before', async () => {
  assert.strictEqual(await verifyPasswordCached('plain', 'plain'), true);
  assert.strictEqual(await verifyPasswordCached('plain', 'other'), false);
  assert.strictEqual(await verifyPasswordCached(await hashPassword('secret'), undefined), false);
});
