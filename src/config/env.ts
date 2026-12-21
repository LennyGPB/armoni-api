import { z } from 'zod';

/**
 * Variables d'environnement, validées au démarrage : l'API refuse de démarrer
 * si une valeur manque ou est invalide (plutôt que d'échouer plus tard en production).
 */
const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET : 32 caractères minimum'),
  /** IDs OAuth Google acceptés comme audience des jetons (web, iOS, Android). */
  GOOGLE_CLIENT_IDS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  /** Bundle ID iOS : audience des jetons « Se connecter avec Apple ». Vide = désactivé. */
  APPLE_BUNDLE_ID: z.string().default(''),
  /** Origines web autorisées (CORS). L'app mobile n'envoie pas d'origine. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),
  /** Clé Anthropic (serveur uniquement). Vide : les routes IA répondent 503. */
  ANTHROPIC_API_KEY: z.string().default(''),
  AI_MODEL: z.string().trim().min(1).default('claude-sonnet-5-5'),
  /** Plafond d'appels IA « portrait » par utilisateur et par 24 h (coût). */
  AI_PROFILE_DAILY_LIMIT: z.coerce.number().int().positive().default(8),
  /** Plafonds de sécurité sur 24 h, tous usages confondus : par utilisateur, puis pour toute l'API. */
  AI_USER_DAILY_LIMIT: z.coerce.number().int().positive().default(150),
  AI_GLOBAL_DAILY_LIMIT: z.coerce.number().int().positive().default(5000),
  /** Recherche de livres : Google Books si la clé est là, sinon Open Library. */
  GOOGLE_BOOKS_API_KEY: z.string().default(''),
  /** Clé secrète RevenueCat (serveur uniquement). Vide : pas d'abonnement, tout est ouvert. */
  REVENUECAT_SECRET_KEY: z.string().trim().default(''),
  /** Valeur de l'en-tête Authorization envoyée par le webhook RevenueCat. */
  REVENUECAT_WEBHOOK_SECRET: z.string().trim().default(''),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `- ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Configuration invalide :\n${issues.join('\n')}`);
  }
  cached = parsed.data;
  return cached;
}
