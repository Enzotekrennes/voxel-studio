---
title: Déploiement
description: Publier l'éditeur comme site statique, sur GitHub Pages avec le workflow fourni ou sur n'importe quel hébergeur, avec le bon chemin de base.
---

L'éditeur est un site statique : tout hébergeur qui sert le contenu de `dist/` convient.
Il n'y a ni serveur à faire tourner ni secret à configurer.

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
GitHub Pages ». Il ne se lance jamais seul : un push ne déploie rien.

### Première publication

1. Dans le dépôt sur GitHub, réglez `Settings > Pages > Source` sur « GitHub Actions ».
2. Dans `Settings > Environments > github-pages`, limitez les déploiements à la branche
   `main`.
3. Dans l'onglet `Actions`, choisissez « Deploy to GitHub Pages » puis « Run workflow ».
4. Ouvrez l'éditeur publié, construisez quelque chose, puis rechargez la page réseau
   coupé : l'éditeur doit s'ouvrir sur votre scène.

### Ce que fait le workflow

| Étape                  | Commande ou action                                       |
| ---------------------- | -------------------------------------------------------- |
| Installation           | `pnpm install --frozen-lockfile`, avec Node.js 24.14.1   |
| Lint                   | `pnpm lint`                                              |
| Vérification des types | `pnpm typecheck`                                         |
| Tests unitaires        | `pnpm test`                                              |
| Build                  | `pnpm build` avec `BASE_PATH` réglé sur `/<repository>/` |
| Publication            | Envoie `dist/` et le déploie sur GitHub Pages            |

Une vérification en échec arrête le workflow avant toute publication. Le workflow n'a
besoin d'aucun secret : il utilise le jeton temporaire fourni par GitHub Actions.

Avec un domaine personnalisé, le site est servi à la racine : réglez `BASE_PATH` sur `/`
dans le workflow.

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

La documentation est un second site statique, construit depuis `documentation/`. Elle a
son propre chemin de base, donné par `DOCS_BASE_PATH`. Pour la servir sous l'éditeur, à
`/<repository>/docs/` :

```bash
DOCS_BASE_PATH=/voxel-studio/docs/ pnpm build
```

Lancez la commande depuis `documentation/`, puis publiez le contenu de
`documentation/dist/` à cette adresse. Le service worker de l'éditeur ne met en cache que
les fichiers de l'éditeur et laisse toute autre adresse au réseau : la documentation se
lit donc toujours en ligne. La documentation ne charge aucun script tiers.
