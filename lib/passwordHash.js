const { hash, verify, Algorithm } = require('@node-rs/argon2');
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

// Cap concurrent Argon2id operations (8 MiB each) so a flood of parallel
// password guesses cannot exhaust container memory.
const MAX_CONCURRENT_ARGON2 = 4;
const MAX_QUEUED_ARGON2 = 16;

let activeArgon2 = 0;
const argon2Queue = [];

class PasswordBusyError extends Error {
  constructor() {
    super('Too many concurrent password checks');
    this.code = 'E_PASSWORD_BUSY';
  }
}

async function withArgon2Slot(fn) {
  if (activeArgon2 >= MAX_CONCURRENT_ARGON2) {
    if (argon2Queue.length >= MAX_QUEUED_ARGON2) {
      throw new PasswordBusyError();
    }
    await new Promise(resolve => argon2Queue.push(resolve));
  }
  activeArgon2++;
  try {
    return await fn();
  } finally {
    activeArgon2--;
    const next = argon2Queue.shift();
    if (next) next();
  }
}

function isArgon2Hash(value) {
  return typeof value === 'string' && value.startsWith('$argon2');
}

function safeEqualUtf8(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

async function hashPassword(password) {
  // Keep parameters modest for broad hardware support (incl. Raspberry Pi),
  // while still using Argon2id.
  return withArgon2Slot(() => hash(password, {
    algorithm: Algorithm.Argon2id,
    timeCost: 3,
    memoryCost: 8192, // KiB (8 MiB)
    parallelism: 1,
    outputLen: 32,
  }));
}

async function verifyPassword(stored, provided) {
  const pass = typeof provided === 'string' ? provided : '';

  if (isArgon2Hash(stored)) {
    return withArgon2Slot(async () => {
      try {
        return await verify(stored, pass);
      } catch {
        return false;
      }
    });
  }

  // Backward compatibility: legacy plaintext stored in metadata JSON.
  return safeEqualUtf8(String(stored ?? ''), pass);
}

// wizard: every file of an upload arrives with the bucket's password. A right one is
// remembered for a while, so it is not hashed again for each file. Only a digest is kept, made
// with a key that exists in this process alone, and wrong passwords are never remembered.
const VERIFIED_MS = 10 * 60 * 1000;
const VERIFIED_MAX = 1000;
const verifiedKey = randomBytes(32);
const verified = new Map();

/** Like verifyPassword(), for a password that is checked again and again. */
async function verifyPasswordCached(stored, provided) {
  // legacy plaintext passwords are cheap to compare
  if (!isArgon2Hash(stored) || typeof provided !== 'string') return verifyPassword(stored, provided);
  const digest = createHmac('sha256', verifiedKey).update(provided).digest();
  // the stored hash is salted, so it stands for one bucket
  const known = verified.get(stored);
  if (known && timingSafeEqual(known, digest)) return true;
  if (!await verifyPassword(stored, provided)) return false;
  if (verified.size >= VERIFIED_MAX) verified.delete(verified.keys().next().value);
  verified.set(stored, digest);
  setTimeout(() => {
    // not an entry that has replaced this one
    if (verified.get(stored) === digest) verified.delete(stored);
  }, VERIFIED_MS).unref();
  return true;
}

module.exports = {
  isArgon2Hash,
  safeEqualUtf8,
  hashPassword,
  verifyPassword,
  verifyPasswordCached,
  PasswordBusyError,
};

