---
title: Tests
description: Les vérifications du projet et comment les lancer - lint, types, tests unitaires, tests navigateur, mesure de performance et tests du script Blender.
---

Le projet a quatre sortes de vérifications. Les trois premières prennent quelques
secondes et sont celles qui tournent sur GitHub : le workflow CI les lance à chaque envoi
sur `main` et sur chaque pull request, et le workflow de déploiement les lance sur
l'éditeur avant de publier. Les autres ne tournent que sur une machine de développement :
voir [Ce qui est vérifié automatiquement](#ce-qui-est-vérifié-automatiquement).

| Vérification          | Commande                                        | Ce qu'elle couvre                                                          |
| --------------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Lint et formatage     | `pnpm lint`                                     | ESLint (règles TypeScript strictes, commentaires obligatoires) et Prettier |
| Types                 | `pnpm typecheck`                                | Le compilateur TypeScript, sans sortie                                     |
| Tests unitaires       | `pnpm test`                                     | Vitest, dans un navigateur simulé : les règles de chaque fonctionnalité    |
| Tests navigateur      | `pnpm e2e`                                      | Playwright et Chromium, sur le build de production                         |
| Mesure de performance | `pnpm perf`                                     | Mesures sur une scène de 200 000 voxels                                    |
| Script Blender        | `blender --background --python blender/tests/…` | Le script d'import, lancé dans Blender 5.1                                 |

## Ce qui est vérifié automatiquement

Le dépôt contient deux workflows, dans `.github/workflows/` :

| Workflow                                             | Démarre                                              | Ce qu'il lance                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`, nommé « CI »                               | À chaque envoi sur `main` et sur chaque pull request | `pnpm lint`, `pnpm typecheck`, `pnpm test` et `pnpm build` à la racine, puis `pnpm check:translations` et `pnpm build` dans `documentation/` |
| `deploy-pages.yml`, nommé « Deploy to GitHub Pages » | À la main uniquement                                 | Les mêmes commandes, puis la publication : voir [Déploiement](/fr/deployment/#ce-que-fait-le-workflow)                                       |

Le workflow CI ne publie rien, et ses permissions se limitent à la lecture du code. Les
deux workflows installent les dépendances avec `pnpm install --frozen-lockfile`, et une
étape en échec arrête l'exécution.

Aucun des deux workflows ne lance les tests navigateur, la mesure de performance, les
tests du script Blender ni les vérifications Ruff de son code Python. Les tests navigateur
et la mesure de performance sont sensibles à la charge de la machine sur laquelle ils
tournent, et les tests du script Blender ont besoin de Blender : lancez-les sur une
machine de développement avant une publication.

## Lint, types et tests unitaires

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

Les tests unitaires vivent à côté du code qu'ils testent, dans `src/**/*.test.ts` et
`*.test.tsx`. Ils couvrent les règles de l'éditeur : outils, symétrie, étapes, formats de
fichier, sauvegarde automatique, taille d'une capture.

Les composants rendus par un test sont démontés après chaque test, avant les hooks
`afterEach` écrits au premier niveau du fichier de test : les globales, les mocks et les
minuteries que le test a remplacés sont encore en place pendant le démontage
(`sequence: { hooks: 'list' }` dans `vite.config.ts`, expliqué en tête de
`vitest.setup.ts`). Un `afterEach` écrit dans un `describe` s'exécute toujours avant le
démontage : n'y restaurez rien qu'un composant monté appelle.

## Tests navigateur

Les tests navigateur pilotent Chromium sur le build de production : ils exercent donc ce
qui est réellement publié. Installez le navigateur une fois :

```bash
pnpm exec playwright install chromium
```

Puis lancez les tests :

```bash
pnpm e2e
```

- Deux builds sont servis : un à la racine de son serveur, et un construit pour le chemin
  de base `/voxel-studio/`, comme sur GitHub Pages. Seuls les tests hors ligne utilisent
  le second.
- Les service workers sont bloqués, pour qu'aucun test ne dépende d'un cache, sauf dans
  les tests hors ligne.
- Les fichiers `e2e/acceptance-f*.spec.ts` sont les tests d'acceptation des
  fonctionnalités. Ils sont écrits de l'extérieur : la scène est relue dans les fichiers
  que l'application enregistre ou exporte, jamais à travers son propre code.
- Les captures d'écran et les fichiers exportés gardés comme preuves vont dans
  `tests/evidence/`, que git ignore.

`E2E_PORT` change le port du serveur d'aperçu (4173 par défaut ; le port suivant est
utilisé aussi).

## Mesure de performance

```bash
pnpm perf
```

La mesure charge une scène de référence d'exactement 200 000 voxels dans le build de
production et relève, dans Chromium avec accélération matérielle, le nombre d'images par
seconde en orbite, le délai entre une modification et l'image qui la montre, la
relecture, les grosses modifications, la sauvegarde automatique, l'export `.glb` et la
mémoire utilisée, puis la même scène dans l'aperçu maquette. Les résultats sont affichés
et écrits dans `perf-results/<label>/`.

La mesure affiche le moteur de rendu WebGL qu'elle a mesuré : vérifiez qu'il nomme la
carte graphique et non un rendu logiciel. `PERF_PORT` et `PERF_LABEL` changent le port et
le nom du dossier de résultats.

Les seuils avec lesquels l'éditeur a été accepté, sur la machine où il a été développé :

| Mesure, sur la scène de 200 000 voxels          | Seuil                         |
| ----------------------------------------------- | ----------------------------- |
| Images par seconde en orbite                    | 50 images par seconde ou plus |
| Délai d'affichage d'un voxel ajouté ou supprimé | Moins de 50 ms                |
| Export `.glb`                                   | Moins de 10 s                 |

## Script Blender

Les tests du script d'import tournent dans Blender 5.1, depuis la racine du dépôt :

```bash
blender --background --python blender/tests/run_tests.py
```

```bash
blender --background --python blender/tests/acceptance_f6.py
```

Le code de sortie est non nul si un test échoue. Sous Windows, si `blender` n'est pas
dans le `PATH`, utilisez le chemin complet de `blender.exe`.

- `run_tests.py` travaille sur `blender/tests/fixtures/three-steps.glb`, un fichier écrit
  par l'éditeur. Ne le modifiez pas à la main : régénérez-le après un changement voulu de
  l'export (voir [Exploitation](/fr/operations/#scripts-de-maintenance)). Les tests
  unitaires de l'éditeur vérifient que le fichier est à jour.
- `acceptance_f6.py` construit ses propres fichiers et vérifie ce que voit un
  utilisateur : rendus, visibilité à des images données, position de `VS_Target`, et état
  du fichier Blender après un import rejeté ou répété.

Lint et formatage du code Python, depuis le dossier `blender/` :

```bash
uvx ruff check .
```

```bash
uvx ruff format --check .
```

## Site de documentation

Depuis le dossier `documentation/`, le build est la vérification : il échoue sur un lien
cassé entre pages.

```bash
pnpm build
```

```bash
pnpm check:translations
```

La seconde commande vérifie que les pages anglaises et françaises correspondent : mêmes
pages, mêmes titres de section dans le même ordre, mêmes blocs de code.

Le workflow CI et le workflow de déploiement lancent tous deux ces deux commandes, après
les vérifications de l'éditeur. Dans le workflow de déploiement, si l'une échoue, rien
n'est publié.
