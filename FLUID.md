# FLUID — l'app en grandes lignes

> Référence produit pour la version mobile (Expo / React Native / NativeWind + API NestJS / Prisma / Railway).
> La version web (`fluid-web`, Next.js) sert de prototype : on reprend le produit et la D.A., pas le code tel quel.

## L'idée

FLUID est un **second cerveau** personnel. On lui dit les choses en vrac (« j'ai dépensé 12 € au café, rappelle-moi d'appeler maman samedi, j'ai lu 20 pages de Dune ») et il **range tout seul** au bon endroit. Il organise la journée, suit les progrès et parle avec un ton choisi par l'utilisateur.

Principes :
- **Simple avant tout** : peu de texte, écrans aérés, une action principale par écran.
- **L'IA propose, l'utilisateur valide** : rien n'est enregistré sans confirmation.
- **Modulaire** : chacun active seulement les modules qui lui servent.
- **Pas de données sensibles** : on ne demande jamais les revenus ni les données de santé.

## Parcours utilisateur

1. **Connexion** : Google, lien magique par email, ou email + mot de passe.
2. **Onboarding** (une question par écran) :
   - qui tu es (identité), qui tu veux devenir (aspirations), tes centres d'intérêt ;
   - ton rythme (lève-tôt / couche-tard, temps libre par jour) ;
   - le ton de FLUID : **Pote** (détendu), **Coach** (cash), **Sage** (posé), **Assistant** (neutre) ;
   - tes modules, puis quelques questions par module activé ;
   - l'IA génère un **portrait**, un **titre de départ** et **3 habitudes** à garder ou non.
3. **Usage quotidien** : accueil → programme du jour → on « dumpe » au fil de la journée → check-in du soir.

## Le cœur : le dump (bouton central)

- L'utilisateur écrit (ou dicte) un message libre.
- L'IA le découpe en **actions atomiques** : tâche, note, dépense, repas, séance, lecture, habitude cochée, idée de voyage, etc.
- L'écran « Voilà ce que j'ai compris » liste les actions : on corrige, on supprime, puis **Tout valider**.
- Si une partie du message concerne un **module désactivé** (ex. une dépense sans le module Budget), FLUID propose de l'activer dans une modale, puis range le message à nouveau.
- L'IA peut aussi proposer des **mises à jour du profil** (nouveau job, nouvelle passion). L'utilisateur les accepte ou non.
- Les dates sont dites telles quelles par l'IA (« demain », « samedi prochain ») et calculées par le serveur dans le fuseau de l'utilisateur.

## Les écrans principaux (barre du bas)

| Onglet | Contenu |
|---|---|
| **Accueil** | Check-in du soir (si c'est l'heure), bilan de la semaine, brief du jour, programme du jour (tâches, séance, habitudes), raccourcis modules, mini-carte de progression |
| **Modules** | Modules actifs (cartes réordonnables, mode « Modifier » pour en retirer) + modules à découvrir (activation en un tap) |
| **Dump** (bouton central) | Saisie libre → validation des actions |
| **Mon cerveau** | Recherche instantanée dans tout ce qui a été confié + questions à l'IA (« Combien j'ai dépensé en restau ce mois-ci ? »), conversations, historique des dumps |
| **Progression** | Niveau, XP, quêtes de la semaine, série (streak) et jokers, badges, XP des 7 derniers jours |

Autres écrans : **Profil** (réponses de l'onboarding, ton, modules, horaires du brief et du check-in, thème de couleur débloqué), **Briefs passés**, **Bilan hebdo**.

## Les modules

| Module | Ce qu'il fait |
|---|---|
| **Lecture** | Bibliothèque, livre en cours, pages / progression, notes et citations, recommandations |
| **Alimentation** | Repas, idées de recettes adaptées au régime, favoris, liste de courses, mode cuisine pas à pas |
| **Voyage** | Envies de voyage, préparation d'un voyage (réservations, moments) |
| **Sport** | Programme personnalisé, séance guidée (mode plein écran), historique, progression |
| **Routines** | Habitudes simples cochées chaque jour, fréquence, séries, régularité |
| **Budget** | Dépenses par catégorie, postes à surveiller, épargne et objectif |

Chaque module a : son écran, ses questions d'onboarding, ses outils pour le dump (actions qu'il sait ranger) et sa carte d'accueil.

## Rituels quotidiens et hebdo

- **Brief du matin** : programme du jour, rédigé avec le ton choisi (« Salut ! Petite journée tranquille : 3 trucs au programme… »). Journée libre → on peut dicter ce qu'on prévoit.
- **Check-in du soir** : comment s'est passée la journée, ce qui reste ; le texte passe par le dump.
- **Bilan de la semaine** : résumé, réussites, ajustements proposés (ex. alléger une habitude trop dure).

## Gamification

- **XP** gagnée en rangeant, en cochant ses habitudes, en finissant ses séances, ses lectures…
- **Niveaux** avec titres ; certains niveaux débloquent des **thèmes de couleur** (accent).
- **Quêtes** hebdomadaires avec récompense, **badges**, **série** de jours actifs avec multiplicateur et **jokers** pour ne pas la perdre.

## Direction artistique

- Fond sombre (thème clair disponible), accent **vert sauge** par défaut, dégradé vert discret qui monte du bas de l'écran.
- **L'entité FLUID** : une bulle organique mate (nacre → vert → vert profond) qui ondule et flotte ; elle sert de mascotte, de loader et de bouton d'écoute.
- **Icônes 3D** : pictogramme en relief sur une bulle qui ondule, à la couleur du module (une couleur par module).
- Blocs à **contour fin** (pas de fond plein), reliés par des « fils liquides » ; choix en **pastilles** reliées par des fils gluants.
- Cases à cocher en **blobs** qui se remplissent de matière.
- Modales en **verre dépoli** (bottom sheet sur mobile).
- Typo : **Outfit** (titres) + **Inter** (texte). Jamais de halo coloré lumineux.
- Bilingue **FR / EN**, accessible (libellés, focus, tailles tactiles).

## Architecture cible (mobile)

- **App** : Expo (expo-router) + TypeScript + NativeWind. Écrans ci-dessus, l'entité et les blobs animés avec Reanimated.
- **API** : NestJS + Prisma (PostgreSQL), hébergée sur **Railway**. Toute la logique IA et les clés API restent **côté serveur**.
- **IA** : modèle Claude via l'API Anthropic. Le dump utilise des **outils** (un par type d'action), sans exécution directe : le serveur valide (Zod), l'utilisateur confirme, puis le serveur enregistre.
- **Auth** : comptes email + mot de passe, Google, lien magique ; jetons pour l'app mobile.
- **Données principales** : User, Profile, UserModule (activé, ordre, réglages), Dump (texte, actions proposées, statut), Task, Note, données de chaque module, progression (XP, quêtes, badges, série), conversations du cerveau.
- **Plus tard** : notifications push (brief du matin, check-in du soir), saisie vocale.
