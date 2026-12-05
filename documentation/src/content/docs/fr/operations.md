---
title: Exploitation
description: Ce qu'il faut surveiller une fois l'éditeur publié, quoi faire quand quelque chose ne va pas, et comment modifier sans casser les scènes déjà sauvegardées.
---

Rien ne tourne sur un serveur : il n'y a aucun service à surveiller et aucune alerte à
recevoir. Garder l'éditeur en bon état se résume à quelques vérifications de temps en
temps et à quelques règles quand vous le modifiez.

## Comptes et secrets

| Service                 | Sert à                      | Secret                                                                        |
| ----------------------- | --------------------------- | ----------------------------------------------------------------------------- |
| GitHub (dépôt et Pages) | Héberger le code et le site | Aucun à gérer : les workflows utilisent le jeton temporaire de GitHub Actions |

Il n'y a aucun autre service. Le fichier `.env` est facultatif et ne contient aucun
secret.

## À vérifier de temps en temps

| Vérification          | Comment                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Failles connues       | `pnpm audit`, puis mettre à jour les dépendances                                                                                                                                                                               |
| Actions des workflows | Elles sont épinglées sur l'empreinte d'un commit et ne se mettent jamais à jour seules : changer ensemble l'empreinte et le commentaire de version, dans `ci.yml` et dans `deploy-pages.yml` pour les actions qu'ils partagent |
| Node.js et pnpm       | Leurs versions sont fixées dans les deux workflows (Node.js 24.14.1) et dans `package.json` (pnpm 12.15.0) : changer tous ces endroits ensemble                                                                                |

Après une mise à jour, lancez les vérifications de [Tests](/fr/testing/) avant de
publier.

## Quand quelque chose ne va pas

| Symptôme                                                  | Quoi faire                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L'éditeur ne démarre plus sur une scène sauvegardée       | Ouvrir l'adresse avec `?reset` à la fin : l'éditeur démarre sur une scène vide                                                                                                                                                                                                   |
| Une ancienne version reste affichée après une publication | Recharger la page une fois, puis cliquer sur « Recharger » dans le message « Nouvelle version disponible. »                                                                                                                                                                      |
| Un fichier est refusé à l'ouverture ou à l'import         | Lire la raison dans le message ; la scène en cours n'a pas été modifiée                                                                                                                                                                                                          |
| « Aperçu maquette » est désactivé                         | Son infobulle donne la raison ; le mode édition et la capture PNG continuent de fonctionner                                                                                                                                                                                      |
| Un workflow s'arrête à une étape de la documentation      | Lancer `pnpm check:translations` et `pnpm build` dans `documentation/` et corriger ce qu'ils signalent, puis envoyer la correction (workflow CI) ou relancer le workflow de déploiement ; rien n'a été publié                                                                    |
| La documentation ne s'ouvre pas sans réseau               | C'est normal : seul l'éditeur fonctionne hors ligne                                                                                                                                                                                                                              |
| Un doute après une modification du code                   | Lancer `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm e2e`, puis les deux suites de tests Blender. Seules les trois premières tournent aussi sur GitHub, à chaque envoi sur `main` et sur chaque pull request : voir [Tests](/fr/testing/#ce-qui-est-vérifié-automatiquement) |

[Sauvegarde, hors ligne et confidentialité](/fr/guides/saving-and-offline/) explique les
messages de la sauvegarde automatique.

## Modifier sans casser

| Vous voulez changer                        | Règle                                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Les couleurs, les espacements, les rayons  | Modifier `src/styles/tokens.css` uniquement : aucun composant n'écrit de valeur à lui                                                                      |
| La liste du dialogue « Raccourcis »        | Modifier `src/features/shell/shell-shortcuts.ts`                                                                                                           |
| L'icône de l'application                   | Modifier `public/icons/app-icon.svg`, puis régénérer les icônes PNG (ci-dessous)                                                                           |
| L'export `.glb`                            | Régénérer le fichier de référence des tests Blender (ci-dessous), et augmenter `GLB_FORMAT_VERSION` si un lecteur ne pourrait plus lire le fichier         |
| Le format `.voxstudio`                     | Il porte un numéro de version : ajouter une migration, ne pas modifier le format en place                                                                  |
| Une ressource chargée depuis un autre site | Elle est bloquée par la politique de sécurité du contenu : la déclarer dans `src/lib/content-security-policy.ts`, en connaissance de cause                 |
| L'interface ou l'un des workflows          | Relire les pages de `documentation/` qui les décrivent, en anglais puis en français, et lancer `pnpm check:translations`                                   |
| Le nom de la base locale ou de sa clé      | Ne pas renommer la base `voxel-studio` ni la clé `voxel-studio:exit-copy` : les scènes déjà sauvegardées chez les utilisateurs ne seraient plus retrouvées |

## Scripts de maintenance

Après un changement de l'icône vectorielle, régénérez les icônes PNG. Le script utilise
le Chromium installé pour les tests navigateur.

```bash
node scripts/generate-app-icons.mjs
```

Après un changement voulu de l'export `.glb`, régénérez le fichier de référence des tests
Blender :

```bash
pnpm vitest run --config scripts/glb-fixture.vitest.config.mjs
```

Vérifiez le code Python et son formatage avec Ruff, depuis le dossier `blender/` :

```bash
uvx ruff check .
```

```bash
uvx ruff format --check .
```

Après un changement des docstrings du script Blender, régénérez sa page de référence,
depuis le dossier `documentation/` :

```bash
pnpm docs:api
```

Cette page est commitée, et rien ne vérifie qu'elle est à jour. La référence TypeScript
ne demande aucune commande : chaque build de la documentation la régénère.
