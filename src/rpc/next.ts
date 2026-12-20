import { AsyncLocalStorage } from 'node:async_hooks';

import { isLocale, type Locale } from '../common/locale.js';
import { prisma } from '../prisma/client.js';

/**
 * Remplaçants des API Next.js utilisées par les server actions copiées de fluid-web
 * (src/modules/<module>/actions.ts, src/actions/*). Elles sont appelées par RpcController,
 * dans le contexte de l'utilisateur authentifié par le JWT.
 */
const store = new AsyncLocalStorage<{ userId: string }>();

export function runAsUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return store.run({ userId }, fn);
}

/** Version synchrone, pour le contexte d'une requête entière. */
export function runWithUser<T>(userId: string, fn: () => T): T {
  return store.run({ userId }, fn);
}

export function currentUserId(): string | null {
  return store.getStore()?.userId ?? null;
}

/** `auth()` de NextAuth : la session de l'utilisateur de la requête. */
export async function auth(): Promise<{ user: { id: string } } | null> {
  const ctx = store.getStore();
  return ctx ? { user: { id: ctx.userId } } : null;
}

/** `getLocale()` de next-intl : la langue du profil. */
export async function getLocale(): Promise<Locale> {
  const ctx = store.getStore();
  if (!ctx) return 'fr';
  const user = await prisma.user.findUnique({
    where: { id: ctx.userId },
    select: { locale: true },
  });
  return user && isLocale(user.locale) ? user.locale : 'fr';
}

/** Pas de cache de pages côté API : l'app recharge ses requêtes elle-même. */
export function revalidatePath(..._args: unknown[]): void {}
export function revalidateTag(..._args: unknown[]): void {}

/** Pas de cookies côté API : les préférences d'affichage vivent dans l'app. */
export async function cookies() {
  return {
    get: (_name: string): { value: string } | undefined => undefined,
    set: (..._args: unknown[]): void => {},
    delete: (..._args: unknown[]): void => {},
  };
}

export const PREFERENCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
