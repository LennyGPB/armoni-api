import { z } from 'zod';

import { PASSWORD_MAX, PASSWORD_MIN } from '../common/password.js';

/** DTO d'entrée de l'auth (Zod, objets stricts : toute clé inconnue est refusée). */

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const signInSchema = z.strictObject({
  email,
  // Pas de règle de longueur minimale à la connexion (seulement à l'inscription).
  password: z.string().min(1).max(PASSWORD_MAX),
});
export type SignInDto = z.infer<typeof signInSchema>;

export const signUpSchema = z.strictObject({
  email,
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
  name: z.string().trim().min(1).max(80).optional(),
  locale: z.enum(['fr', 'en']).optional(),
  timeZone: z.string().max(64).optional(),
});
export type SignUpDto = z.infer<typeof signUpSchema>;

export const idTokenSchema = z.strictObject({
  idToken: z.string().min(20).max(4096),
  /** Apple ne donne le nom qu'à la première connexion : l'app le transmet. */
  name: z.string().trim().min(1).max(80).optional(),
});
export type IdTokenDto = z.infer<typeof idTokenSchema>;

export const refreshSchema = z.strictObject({
  refreshToken: z.string().min(20).max(200),
});
export type RefreshDto = z.infer<typeof refreshSchema>;
