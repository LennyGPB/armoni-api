# armoni-api (backend)

## Préférences
- Réponds en français, concis, sans explications sauf si demandé.
- Modifications minimales et ciblées ; pas de refacto non demandé.
- Demande avant d'ajouter une dépendance. Jamais de travail direct sur main.

## Produit
Voir FLUID.md (vision, dump IA, modules, gamification). Version web de référence : ../fluid-web.

## Stack
NestJS (strict, ESM : imports relatifs en `.js`), Prisma 7 + Neon (client généré dans src/generated/prisma, adapter-pg, PrismaModule global). Clés IA côté serveur uniquement. App mobile : ../armoni-app. Déploiement prévu sur Railway (à la fin).

## Base de données
**Même base Neon et même schéma que fluid-web.** Les migrations de prisma/migrations sont une copie de celles de fluid-web.
- Jamais `prisma migrate reset` ni `db push` : ça toucherait les données de fluid-web.
- Toute nouvelle migration doit être faite d'un seul côté et recopiée dans l'autre projet.

## Commandes
- npm run start:dev / npm run build / npm test
- npx oxlint src/ test/ (le lint type-aware `npm run lint` plante sous Windows)
- npx prisma migrate status / npx prisma generate
- npx nest g resource <nom> pour un nouveau module

Avant de terminer une tâche : build + lint sans erreur.
