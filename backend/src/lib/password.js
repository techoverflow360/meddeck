import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { passwordPepper } from "./config.js";

const scrypt = promisify(scryptCallback);
const VERSION = "1";
const COST = 32768;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 64 * 1024 * 1024;
const DUMMY_SALT = Buffer.from("2d31362d627974652d73616c74", "hex");

function encode(value) {
  return Buffer.from(value).toString("base64url");
}

function decode(value) {
  return Buffer.from(value, "base64url");
}

async function derive(password, salt, { cost = COST, blockSize = BLOCK_SIZE, parallelization = PARALLELIZATION } = {}) {
  const input = `${password}\u0000${passwordPepper()}`;
  return scrypt(input, salt, KEY_LENGTH, {
    N: cost,
    r: blockSize,
    p: parallelization,
    maxmem: Math.max(MAX_MEMORY, 128 * cost * blockSize + 1024 * 1024),
  });
}

export function validatePassword(password) {
  if (typeof password !== "string") return "Enter a password.";
  const length = [...password].length;
  if (length < 5) return "Password must contain at least 5 characters.";
  if (length > 128 || Buffer.byteLength(password, "utf8") > 512) return "Password is too long.";
  return null;
}

export async function hashPassword(password) {
  const error = validatePassword(password);
  if (error) throw new Error(error);
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return ["scrypt", VERSION, COST, BLOCK_SIZE, PARALLELIZATION, encode(salt), encode(hash)].join("$");
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== "string" || typeof encodedHash !== "string") return false;
  const fields = encodedHash.split("$");
  if (fields.length !== 7 || fields[0] !== "scrypt" || fields[1] !== VERSION) return false;
  const cost = Number.parseInt(fields[2], 10);
  const blockSize = Number.parseInt(fields[3], 10);
  const parallelization = Number.parseInt(fields[4], 10);
  if (cost !== COST || blockSize !== BLOCK_SIZE || parallelization !== PARALLELIZATION) return false;
  try {
    const salt = decode(fields[5]);
    const expected = decode(fields[6]);
    if (salt.length !== 16 || expected.length !== KEY_LENGTH) return false;
    const actual = await derive(password, salt, { cost, blockSize, parallelization });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function consumePasswordTiming(password) {
  await derive(typeof password === "string" ? password : "", DUMMY_SALT);
}
