import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  createSerialQueue,
  deleteSecureValue,
  readSecureValue,
  writeSecureValue,
} from './secure-value';

type PinRecord = {
  salt: string;
  hash: string;
  updated_at: string;
};

const PIN_RECORD_PREFIX = 'finnri_security_pin';
const SALT_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

const rightRotate = (value: number, amount: number) =>
  (value >>> amount) | (value << (32 - amount));

const sha256 = (input: string) => {
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  const words: number[] = [];
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;
  let isComposite: Record<number, boolean> = {};

  for (let candidate = 2; primeCounter < 64; candidate += 1) {
    if (!isComposite[candidate]) {
      for (let multiple = candidate * candidate; multiple < 313; multiple += candidate) {
        isComposite[multiple] = true;
      }
      if (primeCounter < 8) {
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      }
      k[primeCounter] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      primeCounter += 1;
    }
  }
  isComposite = {};

  const ascii = input;
  const bitLength = ascii.length * 8;

  for (let i = 0; i < ascii.length; i += 1) {
    words[i >> 2] |= ascii.charCodeAt(i) << (((3 - i) % 4) * 8);
  }
  words[bitLength >> 5] |= 0x80 << (24 - (bitLength % 32));
  words[(((bitLength + 64) >> 9) << 4) + 15] = bitLength;

  for (let block = 0; block < words.length; block += 16) {
    const oldHash = hash.slice(0);
    const w: number[] = [];

    for (let i = 0; i < 64; i += 1) {
      if (i < 16) {
        w[i] = words[block + i] | 0;
      } else {
        const gamma0x = w[i - 15];
        const gamma0 =
          rightRotate(gamma0x, 7) ^ rightRotate(gamma0x, 18) ^ (gamma0x >>> 3);
        const gamma1x = w[i - 2];
        const gamma1 =
          rightRotate(gamma1x, 17) ^ rightRotate(gamma1x, 19) ^ (gamma1x >>> 10);
        w[i] = (w[i - 16] + gamma0 + w[i - 7] + gamma1) | 0;
      }

      const ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
      const maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
      const sigma0 = rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22);
      const sigma1 = rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25);
      const temp1 = (hash[7] + sigma1 + ch + k[i] + w[i]) | 0;
      const temp2 = (sigma0 + maj) | 0;

      hash.pop();
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (let i = 0; i < 8; i += 1) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  return hash
    .map((word) => {
      let hex = '';
      for (let byte = 3; byte + 1; byte -= 1) {
        const value = (word >> (byte * 8)) & 255;
        hex += (value < 16 ? '0' : '') + value.toString(16);
      }
      return hex;
    })
    .join('');
};

const generateSalt = () => {
  let salt = '';
  for (let i = 0; i < 24; i += 1) {
    salt += SALT_CHARS[Math.floor(Math.random() * SALT_CHARS.length)];
  }
  return salt;
};

const pinKey = (userUuid: string) => `${PIN_RECORD_PREFIX}:${userUuid}`;

const timingSafeEqual = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
};

export const isValidSecurityPin = (pin: string) => {
  if (!/^\d{4}$/.test(pin)) return false;
  return !/^(\d)\1{3}$/.test(pin);
};

export const getSecurityPinValidationError = (pin: string) => {
  if (!/^\d{4}$/.test(pin)) {
    return 'PIN must be exactly 4 digits.';
  }
  if (/^(\d)\1{3}$/.test(pin)) {
    return 'Choose a PIN that is not the same digit repeated.';
  }
  return null;
};

/**
 * What AsyncStorage holds once the record itself is in the phone's encrypted
 * storage (SEC-2). It says a PIN was set on this install, so a Keychain entry
 * left over from an earlier install is never mistaken for one.
 */
const MOVED_TO_SECURE = JSON.stringify({ secure: true });

const inOrder = createSerialQueue();

type StoredPin =
  | { status: 'found'; record: PinRecord }
  | { status: 'missing' }
  /** A PIN was set here, and the phone can't give it back. */
  | { status: 'unreadable' };

const parseRecord = (raw: string): StoredPin => {
  try {
    const record = JSON.parse(raw) as Partial<PinRecord>;
    if (typeof record.hash === 'string' && typeof record.salt === 'string') {
      return { status: 'found', record: record as PinRecord };
    }
  } catch {
    // Falls through: a damaged record can't be checked against.
  }
  return { status: 'unreadable' };
};

/** Saves securely when the phone can, and as 1.10 did when it can't. */
const storeRecord = async (userUuid: string, raw: string) => {
  const isSecure = await writeSecureValue(pinKey(userUuid), raw);
  await AsyncStorage.setItem(pinKey(userUuid), isSecure ? MOVED_TO_SECURE : raw);
};

const readStoredPin = (userUuid: string): Promise<StoredPin> =>
  inOrder(async () => {
    const raw = await AsyncStorage.getItem(pinKey(userUuid));
    if (raw === null) return { status: 'missing' };
    if (raw !== MOVED_TO_SECURE) {
      // From 1.10 or earlier, or a phone where secure storage failed before.
      const stored = parseRecord(raw);
      if (stored.status === 'found') await storeRecord(userUuid, raw).catch(() => undefined);
      return stored;
    }
    let read = await readSecureValue(pinKey(userUuid));
    if (read.status === 'failed') read = await readSecureValue(pinKey(userUuid));
    return read.status === 'found' ? parseRecord(read.value) : { status: 'unreadable' };
  });

/**
 * Moves a PIN saved by 1.10 or earlier. Reading it does the move; this is for
 * people who unlock with a fingerprint and would never have it read.
 */
export const secureLocalSecurityPin = async (userUuid?: string | null) => {
  if (userUuid) await readStoredPin(userUuid).catch(() => undefined);
};

/** Whether there is a PIN on this phone that can be checked. */
export const hasLocalSecurityPin = async (userUuid?: string | null) => {
  if (!userUuid) return false;
  return (await readStoredPin(userUuid)).status === 'found';
};

export const saveLocalSecurityPin = async (userUuid: string, pin: string) => {
  const validationError = getSecurityPinValidationError(pin);
  if (validationError) {
    throw new Error(validationError);
  }

  const salt = generateSalt();
  const record: PinRecord = {
    salt,
    hash: sha256(`${salt}:${pin}`),
    updated_at: new Date().toISOString(),
  };
  await inOrder(() => storeRecord(userUuid, JSON.stringify(record)));
};

export const deleteLocalSecurityPin = async (userUuid?: string | null) => {
  if (!userUuid) return;
  await inOrder(async () => {
    await AsyncStorage.removeItem(pinKey(userUuid));
    await deleteSecureValue(pinKey(userUuid));
  });
};

/**
 * `missing` and `unreadable` are not wrong PINs, and the lock screen must not
 * call them that: nothing the person types could ever be right.
 */
export type PinCheck = 'correct' | 'wrong' | 'missing' | 'unreadable';

export const checkLocalSecurityPin = async (userUuid: string, pin: string): Promise<PinCheck> => {
  const stored = await readStoredPin(userUuid);
  if (stored.status !== 'found') return stored.status;
  const { hash, salt } = stored.record;
  return timingSafeEqual(hash, sha256(`${salt}:${pin}`)) ? 'correct' : 'wrong';
};

export const verifyLocalSecurityPin = async (userUuid: string, pin: string) =>
  (await checkLocalSecurityPin(userUuid, pin)) === 'correct';
