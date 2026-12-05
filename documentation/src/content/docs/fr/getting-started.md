---
title: Démarrage
description: Installer les dépendances, lancer l'éditeur en local, construire le site statique et vérifier vos modifications.
---

L'éditeur est un site statique d'une seule page, construit avec Vite. Il n'y a ni serveur
ni base de données à mettre en place.

Pour utiliser l'éditeur sans rien installer, ouvrez celui qui est publié :
[Essayer l'éditeur](https://enzotekrennes.github.io/voxel-studio/).

## Prérequis

- [Node.js](https://nodejs.org/) 24
- [pnpm](https://pnpm.io/) 12

Les versions exactes avec lesquelles le projet est développé sont 24.14.1 pour Node.js et
12.15.0 pour pnpm (champ `packageManager` de `package.json`).

## Installer

Depuis la racine du dépôt :

```bash
pnpm install
```

## Lancer l'éditeur

```bash
pnpm dev
```

Le serveur de développement affiche son adresse (`http://localhost:5173` par défaut). Il
n'a ni service worker ni politique de sécurité du contenu : les deux ne sont ajoutés
qu'aux builds de production.

## Construire le site statique

```bash
pnpm build
```

Le build vérifie les types, puis écrit le site dans `dist/`. Pour servir ce build en
local :

```bash
pnpm preview
```

## Variables d'environnement

Aucune n'est obligatoire. `.env.example` documente celle que lit le build ; copiez-le en
`.env` seulement pour changer une valeur.

| Variable     | Lue par                        | Défaut   | Rôle                                                                                                                   |
| ------------ | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `BASE_PATH`  | `pnpm dev`, `build`, `preview` | `/`      | Chemin sous lequel le site est servi. Commence et finit par `/`. `/voxel-studio/` pour un site de projet GitHub Pages. |
| `E2E_PORT`   | `pnpm e2e`                     | `4173`   | Port du serveur d'aperçu des tests navigateur. Le port suivant est utilisé aussi.                                      |
| `PERF_PORT`  | `pnpm perf`                    | `4174`   | Port du serveur d'aperçu de la mesure de performance.                                                                  |
| `PERF_LABEL` | `pnpm perf`                    | `latest` | Nom du dossier de `perf-results/` où sont écrits les résultats.                                                        |

`BASE_PATH` est validé au démarrage du build : une valeur qui ne commence pas et ne finit
pas par `/` arrête le build avec un message. Une valeur vide compte comme absente. Voir
[Déploiement](/fr/deployment/) pour savoir quand la changer.

:::note[Git Bash sous Windows]
Git Bash réécrit en chemin Windows une variable qui commence par `/`. Définissez
`BASE_PATH` dans un fichier `.env`, ou préfixez la commande par `MSYS_NO_PATHCONV=1`.
:::

## Vérifier vos modifications

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

Ces trois commandes sont aussi lancées sur GitHub : par le workflow CI à chaque envoi sur
`main` et sur chaque pull request, et par le workflow de déploiement avant de publier.
[Tests](/fr/testing/) décrit les tests navigateur, la mesure de performance et les tests
du script Blender, qui ne tournent que sur votre machine.

## Si l'éditeur ne démarre pas

L'éditeur restaure la scène sauvegardée dans le navigateur. Si cette scène l'empêche un
jour de démarrer, ajoutez `?reset` à la fin de l'adresse : l'éditeur démarre sur une
scène vide sans lire la scène sauvegardée. Voir
[Sauvegarde, hors ligne et confidentialité](/fr/guides/saving-and-offline/#démarrer-sans-la-scène-sauvegardée).

## Construire cette documentation

Le site de documentation vit dans `documentation/`, avec ses propres dépendances. Depuis
ce dossier :

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm build
```

Le build écrit le site dans `documentation/dist/`, régénère la référence TypeScript à
partir des commentaires de `src/` et échoue si un lien entre pages est cassé. Il a besoin
que les dépendances du projet racine soient installées aussi, car la référence est
générée à partir des sources de l'éditeur. `documentation/README.md` liste les autres
commandes et les variables du site.
