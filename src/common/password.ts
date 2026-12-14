import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';

/**
 * Hachage des mots de passe : scrypt, sel aléatoire par mot de passe.
 * Format identique à fluid-web (`scrypt$N$r$p$sel$hash`) : les mêmes comptes marchent des deux côtés.
 */
const PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

function derive(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize('NFKC'),
      salt,
      keylen,
      { ...options, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p, keylen } = PARAMS;
  const key = await derive(password, salt, keylen, { N, r, p });
  return [
    'scrypt',
    N,
    r,
    p,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  // Paramètres bornés : un hash altéré ne doit pas pouvoir faire exploser le CPU / la mémoire.
  const N = Number(n);
  const R = Number(r);
  const P = Number(p);
  if (N > 2 ** 17 || R > 16 || P > 4) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(
    password,
    Buffer.from(salt, 'base64url'),
    expected.length,
    { N, r: R, p: P },
  );
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Hash factice : on vérifie quand même un mot de passe si l'email n'existe pas (temps constant). */
let dummy: Promise<string> | null = null;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword('armoni-dummy-password');
  return dummy;
}
