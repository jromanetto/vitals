# AGENTS.md

Règles pour les agents (JR Agent, Claude, Codex…) qui travaillent sur ce dépôt. Elles priment sur `CLAUDE.md`
quand les deux se contredisent (ex. `CLAUDE.md` décrit le push direct sur `main` de Julien).

## Git

- Jamais de push sur `main`, jamais de merge : une branche par demande, puis une PR.
- Titre de PR conventionnel avec l'identifiant Linear : `feat(scope): résumé (VIT-123)`.
- Corps de PR : `Part of VIT-123` (jamais `Fixes`/`Closes`), ce qui change, comment tester.
- Jamais un ticket en Done, même livré : il reste en revue. La recette QA de JR Agent le vérifie en prod et le passe
  en Done si tout ce qu'il demande y est. Livraison partielle : le dire dans le commentaire et créer un ticket pour le reste.

## Avant de pousser

- Installer : `npm ci` (déjà fait à la création du worktree, `paseo.json`).
- Vérifier : `npm test` · `npm run build` (le build fait le typecheck). Ce sont les contrôles du merge automatique.
- `npm run lint` n'est pas configuré (`next lint` ouvre une invite interactive) : ne pas le lancer.
- Signaler dans la PR ce qui n'a pas pu être vérifié.

## Code

- Suivre les conventions existantes ; diffs minimaux, pas de refactor non demandé.
- Aucun secret dans le code, les commits ou les logs (variables d'environnement ou `data/auth.json`, jamais commité).
- Nouvelle dépendance : la justifier dans la PR.

## Contexte projet

- Stack : Next.js 15 (App Router), React 19, TypeScript strict, Tailwind v3, Convex, Drizzle + better-sqlite3,
  iron-session, SDK Anthropic. Détails : `CLAUDE.md`, `README.md`.
- Lancer en local : `node scripts/init_auth.mjs` (crée `data/auth.json`), puis `npm run dev` → http://localhost:3015.
  Données de démonstration : `scripts/seed_demo.mjs`.
- Prod : https://vitals.club. Chaque merge sur `main` est livré automatiquement (GitHub Action « Deploy to VPS »).
  `/api/health-check` doit toujours répondre 200.
- **Données de santé réelles en prod.** Les agents n'ont aucun accès à la prod (serveur, dossier `data/`, Convex de
  prod) et n'en demandent pas : travailler sur des données de démonstration ou les fixtures de `tests/`.
  Ne jamais écrire de donnée de santé, d'e-mail ou de nom réel dans le code, les tests, les PR ou les tickets.
- Zones sensibles : authentification et sessions (`middleware.ts`, `app/api/auth/`, OAuth et MCP), isolation entre
  utilisateurs (toute requête filtre par utilisateur, gardée par `tests/*isolation*.test.ts`), schémas de données
  (`convex/schema.ts`, `lib/db/schema.ts` : pas de migration destructive), chiffrement des profils.
