---
title: Déploiement
description: Publier l'éditeur et cette documentation comme sites statiques, sur GitHub Pages avec le workflow fourni ou sur n'importe quel hébergeur, avec les bons chemins de base.
---

L'éditeur est un site statique : tout hébergeur qui sert le contenu de `dist/` convient.
Il n'y a ni serveur à faire tourner ni secret à configurer. Le workflow fourni publie
cette documentation avec lui, sous `docs/`.

## Chemin de base

L'adresse de chaque script, style et icône, le manifeste web et la portée du service
worker commencent par le chemin sous lequel le site est servi. Ce chemin est inscrit dans
le build par la variable d'environnement `BASE_PATH`.

| Site servi                                        | `BASE_PATH`             |
| ------------------------------------------------- | ----------------------- |
| À la racine de son domaine                        | `/` (valeur par défaut) |
| Comme site de projet GitHub Pages, sous son dépôt | `/<repository>/`        |

Définissez-la au moment du build :

```bash
BASE_PATH=/voxel-studio/ pnpm build
```

La valeur doit commencer et finir par `/` ; sinon le build s'arrête. Dans Git Bash sous
Windows, définissez-la plutôt dans un fichier `.env` : le shell réécrit une variable qui
commence par `/`.

## GitHub Pages

Le dépôt contient un workflow, `.github/workflows/deploy-pages.yml`, nommé « Deploy to
GitHub Pages ». Il construit l'éditeur et cette documentation et publie les deux comme un
seul site : l'éditeur à `/<repository>/`, la documentation à `/<repository>/docs/`. Il ne
se lance jamais seul : un envoi ne déploie rien. Un envoi sur `main` lance seulement le
workflow CI, qui vérifie le code et ne publie rien : voir
[Ce qui est vérifié automatiquement](/fr/testing/#ce-qui-est-vérifié-automatiquement).

Ce projet est publié ainsi : l'éditeur à
<https://enzotekrennes.github.io/voxel-studio/>, cette documentation à
<https://enzotekrennes.github.io/voxel-studio/docs/>.

### Première publication

1. Dans le dépôt sur GitHub, réglez `Settings > Pages > Source` sur « GitHub Actions ».
2. Dans `Settings > Environments > github-pages`, limitez les déploiements à la branche
   `main`.
3. Dans l'onglet `Actions`, choisissez « Deploy to GitHub Pages » puis « Run workflow ».
4. Ouvrez l'éditeur publié, construisez quelque chose, puis rechargez la page réseau
   coupé : l'éditeur doit s'ouvrir sur votre scène.
5. Réseau rétabli, ouvrez `/<repository>/docs/` : la documentation doit s'ouvrir en
   anglais, et son menu de langue doit mener aux pages françaises.

### Ce que fait le workflow

| Étape                            | Où               | Commande ou action                                                                |
| -------------------------------- | ---------------- | --------------------------------------------------------------------------------- |
| Installation                     | Racine           | `pnpm install --frozen-lockfile`, avec Node.js 24.14.1                            |
| Lint                             | Racine           | `pnpm lint`                                                                       |
| Vérification des types           | Racine           | `pnpm typecheck`                                                                  |
| Tests unitaires                  | Racine           | `pnpm test`                                                                       |
| Build de l'éditeur               | Racine           | `pnpm build` avec `BASE_PATH` réglé sur `/<repository>/`                          |
| Installation de la documentation | `documentation/` | `pnpm install --frozen-lockfile`                                                  |
| Vérification des traductions     | `documentation/` | `pnpm check:translations`                                                         |
| Build de la documentation        | `documentation/` | `pnpm build` avec `DOCS_BASE_PATH`, `DOCS_SITE_URL` et `DOCS_REPOSITORY_URL`      |
| Ajout de la documentation        | Racine           | Copie `documentation/dist` vers `dist/docs`                                       |
| Publication                      | Racine           | Envoie `dist/`, éditeur et documentation ensemble, et le déploie sur GitHub Pages |

Une étape en échec arrête le workflow avant toute publication. Cela vaut pour la
documentation : une page française qui ne correspond plus à sa source anglaise, ou un
lien cassé entre deux pages, bloque aussi la publication de l'éditeur. Le workflow n'a
besoin d'aucun secret : il utilise le jeton temporaire fourni par GitHub Actions.

Les trois variables de la documentation viennent du dépôt dans lequel tourne le
workflow :

| Variable              | Valeur dans le workflow       |
| --------------------- | ----------------------------- |
| `DOCS_BASE_PATH`      | `/<repository>/docs/`         |
| `DOCS_SITE_URL`       | `https://<account>.github.io` |
| `DOCS_REPOSITORY_URL` | L'adresse du dépôt sur GitHub |

Avec un domaine personnalisé, le site est servi à la racine, et trois valeurs changent
dans le workflow : réglez `BASE_PATH` sur `/`, `DOCS_BASE_PATH` sur `/docs/` et
`DOCS_SITE_URL` sur l'adresse de ce domaine.

### Après une publication

Un navigateur qui a déjà visité le site continue d'afficher la version qu'il a. Au
prochain chargement de la page avec du réseau, la nouvelle version est téléchargée en
arrière-plan et un message propose de basculer : voir
[Travailler hors ligne](/fr/guides/saving-and-offline/#travailler-hors-ligne).

## Une seule origine pour tous les sites d'un compte

Sur GitHub Pages, tous les sites de projet d'un même compte sont servis depuis la même
origine, `<account>.github.io`. Les navigateurs rattachent le stockage et les caches hors
ligne à l'origine, pas au chemin. Les scènes sauvegardées par l'éditeur peuvent donc être
lues, et son cache modifié, par un script qui tourne sur n'importe quel autre site du
même compte.

- Gardez les autres sites du compte statiques et sans script tiers.
- Ou servez l'éditeur depuis un domaine ou un sous-domaine dédié.

L'éditeur limite lui-même ce que sa page peut charger, avec une politique de sécurité du
contenu écrite dans sa page d'entrée : uniquement des fichiers du site lui-même, aucun
script en ligne, aucun cadre, aucune cible de formulaire. La politique est définie dans
[`CONTENT_SECURITY_POLICY_DIRECTIVES`](/fr/reference/api/lib/content-security-policy/variables/content_security_policy_directives/).
Comme GitHub Pages ne permet pas à un site de définir des en-têtes HTTP, la politique est
transmise par un élément `<meta>`, qui ne peut pas interdire à d'autres sites d'afficher
la page dans un cadre.

## Un autre hébergeur

Construisez avec le `BASE_PATH` de l'endroit où vivra le site, puis envoyez le contenu de
`dist/`. L'hébergeur doit servir les fichiers en HTTPS : les service workers, et donc le
mode hors ligne, en ont besoin.

Toute ressource chargée depuis un autre site (police, image, script) est bloquée par la
politique de sécurité du contenu. Déclarez-la dans `src/lib/content-security-policy.ts`,
en connaissance de cause.

## Ce site de documentation

La documentation est un second site statique, construit depuis `documentation/`, avec
son propre chemin de base, donné par `DOCS_BASE_PATH`. Sur GitHub Pages, il n'y a rien à
faire à la main : le workflow la construit et la publie à `/<repository>/docs/`, à côté
de l'éditeur.

Pour la construire vous-même pour la même adresse, pour un autre hébergeur ou pour
vérifier une modification, lancez ceci depuis `documentation/` :

```bash
DOCS_BASE_PATH=/voxel-studio/docs/ pnpm build
```

Le site est écrit dans `documentation/dist/`. Sur un autre hébergeur, publiez ce dossier
à l'adresse que désigne le chemin de base.

La documentation n'est pas disponible hors ligne. Le service worker de l'éditeur ne met
en cache que les fichiers de l'éditeur et laisse toute autre adresse au réseau, pages
sous `docs/` comprises. La documentation ne charge aucun script tiers.
