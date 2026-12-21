import { MODULE_KEYS, type ModuleKey } from '../modules/keys.js';

/** Le découpage gratuit / Premium : tout se règle ici. */
export const FREE_MODULES: readonly ModuleKey[] = [
  'ROUTINES',
  'READING',
  'SLEEP',
  'MENTAL',
];
/** Questions à « Mon cerveau » par jour, sans abonnement. */
export const FREE_BRAIN_DAILY_LIMIT = 3;

/** Un seul abonnement suffit à deux pour ce qui se partage. */
export const SHARED_MODULES: readonly ModuleKey[] = ['COUPLE', 'FOOD'];

/** L'accès (« entitlement ») défini dans RevenueCat. */
export const ENTITLEMENT = 'armoni_premium';

export type Access = { premium: boolean; locked: ReadonlySet<ModuleKey> };

export function accessFor(premium: boolean, partnerPremium: boolean): Access {
  if (premium) return { premium, locked: new Set() };
  return {
    premium,
    locked: new Set(
      MODULE_KEYS.filter(
        (key) =>
          !FREE_MODULES.includes(key) &&
          !(partnerPremium && SHARED_MODULES.includes(key)),
      ),
    ),
  };
}

/** Rejoindre quelqu'un reste possible sans abonnement : c'est ce qui ouvre le partage. */
const ALWAYS_OPEN = new Set([
  '/rpc/couple/peekInviteAction',
  '/rpc/couple/joinAction',
  '/rpc/couple/leaveAction',
]);

/** Le module auquel appartient une route ; null si elle n'est à aucun module. */
export function moduleOfPath(path: string): ModuleKey | null {
  if (ALWAYS_OPEN.has(path)) return null;
  // Le routeur ignore la casse et décode les paramètres : on lit le chemin comme lui.
  let clean = path;
  try {
    clean = decodeURIComponent(path);
  } catch {
    // Chemin mal encodé : le routeur le refusera.
  }
  const [first, second] = clean.toLowerCase().split('/').filter(Boolean);
  const name = first === 'rpc' || first === 'views' ? second : first;
  return MODULE_KEYS.find((key) => key.toLowerCase() === name) ?? null;
}

type Subscriber = {
  entitlements?: Record<
    string,
    {
      expires_date: string | null;
      grace_period_expires_date?: string | null;
      product_identifier?: string;
    }
  >;
};

/** Réponse de RevenueCat → ce qu'on garde. Le délai de grâce (paiement en échec) compte. */
export function readSubscriber(subscriber: Subscriber, now = new Date()) {
  const entitlement = subscriber.entitlements?.[ENTITLEMENT];
  if (!entitlement) return { active: false, expiresAt: null, productId: null };
  const productId = entitlement.product_identifier ?? null;
  // Sans date de fin : accès à vie (offert depuis RevenueCat).
  if (entitlement.expires_date === null)
    return { active: true, expiresAt: null, productId };
  const expiresAt = new Date(
    Math.max(
      Date.parse(entitlement.expires_date),
      Date.parse(entitlement.grace_period_expires_date ?? '') || 0,
    ),
  );
  return { active: expiresAt > now, expiresAt, productId };
}
