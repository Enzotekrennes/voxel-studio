# Voxel Studio

[English](README.md) · **Français**

[![CI](https://github.com/Enzotekrennes/voxel-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/Enzotekrennes/voxel-studio/actions/workflows/ci.yml)

Un éditeur de voxels qui fonctionne dans le navigateur et retient l'ordre dans lequel vous
construisez. Chaque voxel porte le numéro de l'étape de construction où il a été posé.
L'export `.glb` conserve ces étapes, et un script pour Blender en fait une animation de
construction.

<p align="center">
  <img src=".github/assets/editor.gif" width="960" alt="Voxel Studio montre une coupe de route terminée : la caméra tourne autour du modèle, l'aperçu maquette ajoute des ombres douces et des biseaux, puis la frise rejoue une à une les douze étapes de construction">
</p>

**[Essayer l'éditeur](https://enzotekrennes.github.io/voxel-studio/)** ·
**[Documentation](https://enzotekrennes.github.io/voxel-studio/docs/fr/)** (français et
anglais)

## Fonctionnalités

- **Construire** : une scène jusqu'à 256 voxels par axe, avec les outils Ajouter,
  Supprimer, Peindre, Boîte et Remplissage, une pipette, la symétrie en miroir et une
  palette de 255 couleurs. Chaque action s'annule.
- **Étapes de construction** : la touche `N` passe à l'étape suivante. La frise rejoue la
  construction étape par étape.
- **Fichiers** : enregistrer et ouvrir un projet (`.voxstudio`), importer et exporter des
  fichiers MagicaVoxel (`.vox`), exporter en `.glb` avec un maillage par étape.
- **Aperçu maquette** : table, ombres douces, occlusion ambiante et biseaux, avec capture
  PNG en taille simple ou double.
- **Hors ligne** : une fois chargé, l'éditeur se recharge sans réseau.

L'interface est en français. Il faut un écran d'au moins 1024 px de large, une souris et
un clavier, et un navigateur avec WebGL 2 et l'accélération matérielle. L'éditeur est
testé sous Chromium.

## De l'éditeur à Blender

<p align="center">
  <img src=".github/assets/blender-render.png" width="640" alt="La coupe de route rendue dans Blender après le passage du script d'import">
</p>

1. Dans l'éditeur, choisissez `Exporter > .glb avec étapes`.
2. Dans Blender 5.1, installez `blender/voxel_studio_import.py` comme add-on, ou lancez-le
   en ligne de commande :

   ```sh
   blender --python blender/voxel_studio_import.py -- --input scene.glb --frames-per-step 12
   ```

3. Le script crée les objets des étapes, leur animation d'apparition et un objet vide
   nommé `VS_Target` qui se déplace d'étape en étape. Attachez-y votre propre modèle de
   main.

[blender/README.md](blender/README.md) (en anglais) décrit les options, ce que l'import
crée et les fichiers qu'il refuse.

## Confidentialité

Rien de ce que vous construisez ne quitte votre machine. Il n'y a ni compte, ni serveur,
ni mesure d'audience, ni appel à un service tiers. Les scènes sont enregistrées dans le
stockage de votre navigateur (IndexedDB et localStorage) et y restent tant que vous
n'effacez pas les données du site. L'hébergeur qui sert les fichiers (GitHub Pages pour la
démo publique) voit les journaux de requêtes habituels, adresse IP comprise, comme tout
hébergeur.

## Prérequis

- [Node.js](https://nodejs.org/) 24
- [pnpm](https://pnpm.io/) 12
- Blender 5.1, seulement pour le script d'import et ses tests

## Lancer

```sh
pnpm install
pnpm dev       # serveur de développement, http://localhost:5173
pnpm build     # site statique dans dist/
pnpm preview   # sert ce build en local
```

`npm run dev` fonctionne aussi une fois les dépendances installées.

Si l'éditeur ne démarre plus sur une scène enregistrée dans le navigateur, ouvrez-le avec
`?reset` à la fin de l'adresse : il démarre sur une scène vide sans lire la scène
enregistrée.

## Tester

```sh
pnpm lint        # ESLint et Prettier
pnpm typecheck   # TypeScript, mode strict
pnpm test        # tests unitaires (Vitest + Testing Library)
pnpm exec playwright install chromium   # une fois, avant le premier passage navigateur
pnpm e2e         # tests navigateur (Playwright) contre le build de production
pnpm perf        # mesures de performance sur une scène de 200 000 voxels, dans perf-results/
```

Le script Blender a ses propres tests, lancés par Blender 5.1 lui-même :

```sh
blender --background --python blender/tests/run_tests.py
blender --background --python blender/tests/acceptance_f6.py
```

Chaque envoi lance le lint, la vérification des types, les tests unitaires et les deux
builds (`.github/workflows/ci.yml`). Les tests navigateur et Blender se lancent en local.

## Variables d'environnement

Aucune n'est obligatoire. `.env.example` documente celle que lit le build.

| Variable     | Lue par                        | Défaut   | Rôle                                                                                                                   |
| ------------ | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `BASE_PATH`  | `pnpm dev`, `build`, `preview` | `/`      | Chemin sous lequel le site est servi. Commence et finit par `/`. `/voxel-studio/` pour un site de projet GitHub Pages. |
| `E2E_PORT`   | `pnpm e2e`                     | `4173`   | Port du serveur de prévisualisation des tests navigateur. Le port suivant est utilisé aussi.                           |
| `PERF_PORT`  | `pnpm perf`                    | `4174`   | Port du serveur de prévisualisation des mesures de performance.                                                        |
| `PERF_LABEL` | `pnpm perf`                    | `latest` | Nom du dossier de `perf-results/` où les résultats sont écrits.                                                        |

## Documentation

La documentation est publiée sur <https://enzotekrennes.github.io/voxel-studio/docs/fr/>.
Sa source, en anglais et en français, est dans `documentation/` : guides de l'éditeur, des
formats de fichier et du script Blender, et référence d'API générée depuis le code. Elle a
ses propres dépendances.

```sh
cd documentation
pnpm install
pnpm dev     # serveur de développement
pnpm build   # vérifie chaque lien interne, écrit le site dans documentation/dist/
```

Réglez `DOCS_BASE_PATH` quand elle n'est pas servie à la racine de son domaine ; voir
[documentation/README.md](documentation/README.md) (en anglais).

## Déployer

Le site est statique : tout hébergeur qui sert le contenu de `dist/` convient. Réglez
`BASE_PATH` au moment du build quand le site n'est pas servi à la racine de son domaine.

Le dépôt contient un workflow GitHub Pages, `.github/workflows/deploy-pages.yml`. Il ne se
lance jamais seul.

1. Dans le dépôt sur GitHub, réglez `Settings > Pages > Source` sur « GitHub Actions ».
2. Dans `Settings > Environments > github-pages`, limitez les déploiements à la branche
   `main`.
3. Dans l'onglet `Actions`, choisissez « Deploy to GitHub Pages » puis « Run workflow ».

Le workflow lance le lint, la vérification des types et les tests unitaires, construit
l'éditeur pour `/<dépôt>/` et le site de documentation pour `/<dépôt>/docs/`, puis publie
les deux. La documentation n'est pas mise en cache pour un usage hors ligne.

Tous les sites d'un même compte GitHub partagent la même origine (`<compte>.github.io`),
donc le stockage du navigateur et le cache hors ligne : gardez les autres sites du compte
sans script tiers, ou servez l'éditeur depuis son propre domaine.

## Scripts de maintenance

```sh
node scripts/generate-app-icons.mjs   # après un changement de public/icons/app-icon.svg
pnpm vitest run --config scripts/glb-fixture.vitest.config.mjs   # après un changement voulu de l'export .glb
```

Lint et formatage du code Python avec [Ruff](https://docs.astral.sh/ruff/), depuis le
dossier `blender/` :

```sh
uvx ruff check .
uvx ruff format --check .
```

## Licence

[MIT](LICENSE)
