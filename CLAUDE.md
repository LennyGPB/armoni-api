# armoni-api (backend)

## Préférences
- Réponds en français, concis, sans explications sauf si demandé.
- Modifications minimales et ciblées ; pas de refacto non demandé.
- Demande avant d'ajouter une dépendance. Jamais de travail direct sur main.

## Produit
Voir FLUID.md (vision, dump IA, modules, gamification). L'ancienne version web (../fluid-web) n'est plus qu'un site vitrine : son code d'app est dans son historique git (`357b371`).

## Stack
NestJS (strict, ESM : imports relatifs en `.js`), Prisma 7 + Neon (client généré dans src/generated/prisma, adapter-pg, PrismaModule global). Clés IA côté serveur uniquement. App mobile : ../armoni-app. Déploiement prévu sur Railway (à la fin).

## Sécurité (à respecter partout)
- Guard JWT global : toute route exige un jeton, sauf `@Public()`. L'id vient de `@CurrentUserId()` ; toujours filtrer par `userId`.
- DTO = schémas Zod stricts (`z.strictObject`) passés à `@Body({ schema })` / `@Query({ schema })`.
- Rate limit global (ThrottlerGuard) + `@Throttle` plus strict sur auth et IA.
- Jamais de hash de mot de passe ni de secret dans une réponse ou un log.
- Config validée au démarrage dans src/config/env.ts (ajouter chaque nouvelle variable au schéma).

## Auth
Accès JWT 15 min (HS256) + refresh opaque 60 j, haché dans la table Session (préfixe `mobile:`), à usage unique.
Routes : POST /auth/sign-up, /auth/sign-in, /auth/google, /auth/apple (501 tant que APPLE_BUNDLE_ID est vide), /auth/refresh, /auth/sign-out, /auth/sign-out-all ; GET /me ; GET /health.

## Onboarding / IA
GET /onboarding (état pour reprendre), POST /onboarding/step {step, data, nextStep} (data validé par le schéma de l'étape), /onboarding/goto, /onboarding/generate (portrait IA : 4/min + AI_PROFILE_DAILY_LIMIT par 24 h), /onboarding/finish {keptHabits} ; GET /books/search?q=.
Domaine porté de fluid-web : src/modules/registry.ts, src/profile/*, src/ai/* (libellés EN du contexte : src/ai/labels-en.ts). Ces copies sont maintenant la seule version.

## Dump
POST /dump {text, timeZone?} → actions proposées (6/min + 30 par heure), POST /dump/:id/confirm {actions} (revalidées, exécutées en une transaction), POST /dump/:id/cancel ; PUT /me/modules/:key {enabled}.
POST /dump accepte aussi `photo` (JPEG base64, jamais enregistré, 20 par 24 h : `photo_quota`) et `link` {url, title?, text?} (page déjà lue par le téléphone : l'API n'ouvre jamais d'adresse) : src/dump/source.ts (propre à Armoni, consignes de l'IA comprises). Seul POST /dump accepte un gros corps (src/main.ts). `saveRecipe` range une recette dans FavoriteRecipe ; `idea` = inventée depuis une photo, écartée si elle contient un aliment à éviter.
Logique copiée de fluid-web (imports réécrits, `.js`) : src/dump/* (lib/ai/dump), src/modules/<module>/* (services + dump/), src/daily/*, src/profile/apply.ts. Le client Prisma global de ce code est `src/prisma/client.ts` (même instance que PrismaService). Résumés traduits : src/dump/summary-messages.ts + src/common/icu.ts.

## Accueil
GET /home?tz= (programme du jour, étapes du check-in), GET /home/brief (brief IA, 1 par jour, texte de secours si IA indisponible), POST /home/brief/:id/read ; POST /tasks/:id/status {status}, /tasks/:id/postpone ; POST /habits/:id/today {done} ; POST /checkin (idempotent par jour), /checkin/:id/dump {dumpId}.
Logique copiée de fluid-web : src/daily/* (brief, faits, tâches, check-in), src/brief/* (lib/ai/brief), src/modules/<module>/brief.ts. Pas encore : couleur de couverture calculée (sharp non installé). `reviewWeek` dans /home = lundi de la semaine dont la revue attend.

## Actions (RPC) et lectures
- `POST /rpc/:namespace/:action {args}` (src/rpc) : exécute telles quelles les server actions de fluid-web copiées dans src/actions/* et src/modules/*/actions.ts. Liste blanche : src/rpc/rpc.registry.ts (actions IA en plus : 10/min). Les actions valident elles-mêmes leurs entrées (Zod) et renvoient `{ok:false}` au lieu de lever.
- Shims Next (src/rpc/next.ts) : `auth()` lit l'utilisateur via AsyncLocalStorage (`runAsUser`), `getLocale()`, `revalidatePath`/`cookies` sans effet.
- Lectures des écrans : `GET /views/...` (src/views, un contrôleur par domaine : cards, routines, reading, budget, sport, food, travel, review). Toujours filtrer par userId.
- Mon cerveau : POST /brain/ask {conversationId|null, question} (réponse d'un bloc, 10/min + 40 questions/jour ; en cas d'échec IA la question est retirée), GET /views/brain, /views/brain/:id, /views/dumps.
- Progression : GET /views/progress, /views/progress/quests/:questId (titre de niveau généré par IA au premier appel). Retours XP : rpc progress pullXpFeedbackAction / markXpSeenAction. `streak.savedYesterday` : un joker a gardé la série hier.
- Récap du mois (src/recap, propre à Armoni) : GET /views/recap → mois écoulé tiré de l'historique d'XP (null sous 3 jours actifs).
- Profil : GET /views/profile ; PATCH /me {locale?, theme?} (204). Après un changement de langue, l'app appelle POST /me/translate (src/me/translate.ts) : traduit par IA les textes déjà enregistrés (habitudes, portrait, quêtes, paliers, programme de sport, brief du jour). Tout nouveau texte IA stocké doit y être ajouté.
- Notifications de l'app : GET /views/reminders (7 prochains jours + voyages à 60 jours ; jamais de montant, de titre de tâche ni de nom d'habitude). Suppression du compte : DELETE /me (cascade ; toute nouvelle table liée à User doit être en `onDelete: Cascade`).
- Budget du mois (src/budget, propre à Armoni) : GET /views/budget/plan (abonnements payés/non, revenus, achats prévus, dépenses, solde prévu, disponible) ; POST /budget/subscriptions/:id/paid {paid} ; POST/PATCH/DELETE /budget/incomes(/:id) ; POST/PATCH/DELETE /budget/purchases(/:id) ; POST /budget/purchases/reset. Tables Income et PlannedPurchase (migration 20261216220000, recopiée dans fluid-web).
- Modules propres à Armoni : src/modules/{mental,sleep,pets,couple} (dump, actions RPC, lectures GET /views/<module>). fluid-web les ignore : il filtre les clés et les XP qu'il ne connaît pas (`knownModules`, `isXpSource`). Toute nouvelle valeur d'enum doit passer par ces filtres côté web.
- Liens entre modules : `link` dans GET /home (src/home/link.ts = règles pures, link.service.ts = lecture et effets) : mauvaise nuit → séance plus courte, sortie → dîner retiré, voyage → habitudes en pause, date → cadeau. Une par jour au plus ; POST /home/link {id, accepted} ; seule la réponse est gardée (LinkAnswer), jamais reposée. Une erreur ne prive pas l'accueil. Pause de voyage : `trip` dans `Habit.pauses`, elle suit les dates du voyage (`syncTripPauses`).
- À deux (Household) : planning et courses vivent chez la personne qui a invité. Tout accès à MealPlan ou ShoppingListItem passe par `foodOwner(userId)` (src/modules/food/household.ts), l'historique par `mealPlanScope`, la cuisine par `getCookingSettings` (allergies des deux). Invitation, arrivée, départ : food/share.ts (au départ et à la suppression d'un compte, chacun garde une copie). fluid-web l'ignore.
- Copié de fluid-web aussi : src/progress, src/brain, src/review (revue de la semaine), src/common/{rate-limit,in-flight,category-labels}.ts.

## Base de données
**Base Neon de production**, utilisée par l'app. Ce projet est le seul à porter le schéma et les migrations.
- Jamais `prisma migrate reset` ni `db push` : ça toucherait les vraies données.

## Commandes
- npm run start:dev / npm run build / npm test / npm run test:e2e
- npx oxlint src/ test/ (le lint type-aware `npm run lint` plante sous Windows)
- npx prisma migrate status / npx prisma generate
- npx nest g resource <nom> pour un nouveau module

Avant de terminer une tâche : build + lint sans erreur.
