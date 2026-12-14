import { hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('vérifie le bon mot de passe et refuse le mauvais', async () => {
    const hash = await hashPassword('un-mot-de-passe');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    await expect(verifyPassword('un-mot-de-passe', hash)).resolves.toBe(true);
    await expect(verifyPassword('autre', hash)).resolves.toBe(false);
  });

  it('refuse un hash aux paramètres démesurés', async () => {
    await expect(
      verifyPassword('x', 'scrypt$1048576$8$1$c2FsdA$aGFzaA'),
    ).resolves.toBe(false);
  });

  it('refuse un format inconnu', async () => {
    await expect(verifyPassword('x', 'bcrypt$abc')).resolves.toBe(false);
  });
});
