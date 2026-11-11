---
title: Architecture
description: Comment l'éditeur est organisé, comment les données circulent d'un clic à un fichier, le modèle de données, les formats de fichier et les décisions qui les expliquent.
---

Cette page s'adresse à ceux qui modifient le code. Elle explique comment l'éditeur est
construit, où se trouvent les choses et pourquoi les principaux choix ont été faits. Les
signatures sont dans la [référence TypeScript](/fr/reference/api/), générée à partir des
commentaires du code.

## Stack

| Brique           | Choix                                                                            | Pourquoi                                                     |
| ---------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Application      | Vite, React 19, TypeScript strict                                                | Un site statique d'une seule page, sans serveur              |
| Vue 3D           | Three.js, piloté de façon impérative                                             | Garde 200 000 voxels fluides ; React est limité aux panneaux |
| État d'interface | Stores Zustand                                                                   | Partagés par les composants React et par le code hors React  |
| Styles           | CSS avec variables (`src/styles/tokens.css`)                                     | Une seule source pour chaque couleur, espacement et rayon    |
| Données          | IndexedDB pour la sauvegarde automatique, fichiers `.voxstudio` validés avec Zod | Local, hors ligne, aucune donnée personnelle                 |
| Hors ligne       | `vite-plugin-pwa` (service worker)                                               | L'éditeur se recharge sans réseau                            |
| Blender          | Un seul script Python pour Blender 5.1, dans `blender/`                          | Installé comme add-on ou lancé en ligne de commande          |
| Outillage        | pnpm, ESLint, Prettier, Vitest, Playwright ; Ruff pour le code Python            |                                                              |

Il n'y a ni back-end ni automatisation : tout se passe dans le navigateur.

## Organisation du dépôt

```text
src/
  features/
    scene/      grid in chunks, palette, commands, history (pure TypeScript)
    editing/    ray picking, tools, symmetry, editing store
    viewport/   Three.js engine, chunk meshing, camera, maquette preview
    steps/      current step, replay
    storage/    automatic save, project file
    formats/    .vox, greedy mesher, .glb
    offline/    base path, service worker registration
    shell/      top bar, tool column, palette panel, timeline, dialogs
  components/ui/  generic interface components
  lib/            content security policy, Zod configuration
  styles/         design tokens and base styles
blender/          voxel_studio_import.py, its tests and their reference file
e2e/              browser tests and performance run
scripts/          maintenance scripts
documentation/    this site
```

Chaque fonctionnalité expose son interface publique dans un `index.ts` ; les autres
fonctionnalités n'importent que depuis ce fichier. Ces fichiers d'index sont les modules
de la [référence TypeScript](/fr/reference/api/).

## Flux de données

| Flux              | Chemin                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Édition           | Souris → rayon à travers la grille → outil → commande (différentiel de voxels) → grille, chunks marqués modifiés → remaillage de ces chunks → image |
| Étapes            | `N` → étape en cours incrémentée → les voxels posés ensuite la portent. Frise → seuil d'étape du matériau des voxels                                |
| Sauvegarde locale | Commande appliquée → écriture différée dans IndexedDB. Page masquée ou quittée → copie synchrone dans `localStorage`                                |
| Fichier projet    | « Enregistrer » → document JSON téléchargé. « Ouvrir » → validation → nouvelle scène                                                                |
| `.vox`            | Fichier → blocs `SIZE`, `XYZI`, `RGBA` → nouvelle scène avec sa palette. Scène → fichier                                                            |
| `.glb`            | Grille → greedy meshing par étape → scène Three.js, un maillage par étape → `GLTFExporter` → fichier                                                |
| Blender           | `.glb` → import glTF de Blender → propriété personnalisée `step` → images clés d'échelle par objet et images clés de position de `VS_Target`        |

Les seules entrées que l'application ne maîtrise pas sont les fichiers ouverts par
l'utilisateur (`.voxstudio`, `.vox`) et la scène trouvée dans le stockage du navigateur.
Chacune est validée entièrement (taille, bornes, nombre de voxels, poids) avant que la
scène en cours soit remplacée.

## Modèle de données

| Objet      | Contenu                                                                                   | Référence                                                                    |
| ---------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Scène      | Nom, grille de voxels, palette, étape en cours, nombre d'étapes                           | [`Scene`](/fr/reference/api/features/scene/interfaces/scene/)                |
| Grille     | Taille de 1 à 256 voxels par axe, stockée en chunks de 32³ alloués à la première écriture | [`VoxelGrid`](/fr/reference/api/features/scene/classes/voxelgrid/)           |
| Voxel      | Index de couleur sur 1 octet (0 = vide) et étape de construction sur 2 octets (1 à 65535) | [`Voxel`](/fr/reference/api/features/scene/interfaces/voxel/)                |
| Palette    | 255 couleurs RVBA, adressées par l'index 1 à 255                                          | [`Palette`](/fr/reference/api/features/scene/classes/palette/)               |
| Commande   | Les voxels qu'une action modifie, avant et après ; jamais une copie de la grille          | [`Command`](/fr/reference/api/features/scene/interfaces/command/)            |
| Historique | Piles annuler et rétablir, bornées à 100 commandes et 2 millions de voxels modifiés       | [`CommandHistory`](/fr/reference/api/features/scene/classes/commandhistory/) |

## Formats de fichier

| Format       | Écrit par                                 | Lu par                           | Décrit dans                                                      |
| ------------ | ----------------------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| `.voxstudio` | `src/features/storage/project-file.ts`    | Le même fichier                  | [Fichier projet](/fr/guides/files/#fichier-projet-voxstudio)     |
| `.vox`       | `src/features/formats/vox/vox-writer.ts`  | `vox-reader.ts`, même dossier    | [Fichier MagicaVoxel](/fr/guides/files/#fichier-magicavoxel-vox) |
| `.glb`       | `src/features/formats/glb/glb-builder.ts` | `blender/voxel_studio_import.py` | [Export pour Blender](/fr/guides/files/#export-pour-blender-glb) |

La sauvegarde automatique stocke le texte d'un fichier projet : une scène restaurée passe
donc par la même validation qu'un fichier ouvert.

## Décisions clés

| #   | Décision                                                                                                                                                                                                | Plutôt que                                                             | Raison                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| D1  | Three.js piloté de façon impérative ; React pour l'interface seulement                                                                                                                                  | react-three-fiber                                                      | Le rendu par chunks et le lancer de rayon tournent hors du cycle React ; moins de surcoût à 200 000 voxels |
| D2  | Vite, application monopage statique                                                                                                                                                                     | Next.js                                                                | Ni serveur ni routage                                                                                      |
| D3  | Grille découpée en chunks de 32³ ; par voxel, un index de couleur (1 octet) et une étape (2 octets)                                                                                                     | Un tableau dense unique ; une liste d'objets                           | Mémoire compacte ; seul le chunk modifié est remaillé                                                      |
| D4  | Mode édition : un maillage par chunk, faces cachées supprimées. Greedy meshing réservé à l'export                                                                                                       | Un maillage instancié par voxel                                        | Moins de triangles et un seul appel de dessin par chunk ; le maillage d'un chunk reste instantané          |
| D5  | Relecture : un attribut d'étape par sommet et un seuil dans le shader                                                                                                                                   | Remailler à chaque mouvement de la frise                               | La frise se parcourt sans recalcul de géométrie                                                            |
| D6  | `.glb` : un maillage par étape (`step_0001`…), `extras.step` sur chaque nœud, couleurs par sommet, greedy meshing par étape                                                                             | Un attribut personnalisé par sommet ; un fichier JSON à côté du modèle | Un objet Blender par étape : l'animation revient à animer des objets ; un seul fichier                     |
| D7  | Lancer de rayon par parcours de la grille case par case (DDA), sur les données                                                                                                                          | Le raycaster de Three.js sur la géométrie                              | Un coût indépendant du nombre de triangles ; donne directement le voxel et la face                         |
| D8  | Annuler et rétablir par commandes qui stockent le différentiel de voxels                                                                                                                                | Une copie complète de la grille                                        | Mémoire bornée sur les grandes scènes                                                                      |
| D9  | `.vox` : grille limitée à 256 par axe et 255 couleurs ; l'import lit le premier modèle et place tout à l'étape 1 ; l'export perd les étapes                                                             | Gérer tout le graphe de scène `.vox`                                   | Le `.vox` est un format d'échange avec MagicaVoxel, pas un format de travail                               |
| D10 | Script Blender : chaque étape apparaît par une animation d'échelle ; les morceaux d'une étape grandissent chacun depuis son propre centre ; l'objet vide `VS_Target` se place au centre de chaque étape | Animer un modèle de main                                               | La main est attachée à la cible par l'utilisateur                                                          |
| D11 | Textes d'interface en français, code et commentaires en anglais                                                                                                                                         | Une interface bilingue                                                 | La traduction de l'interface est hors périmètre                                                            |

## À savoir avant de modifier le code

- **Étapes et faces.** Dans le mode édition comme dans l'export, une face entre deux
  voxels n'est omise que si le voisin appartient à la même étape ou à une étape
  antérieure. Une étape reste donc une forme fermée tant que les étapes suivantes sont
  masquées.
- **Blocage de l'édition.** Le store d'édition applique un blocage mais ne décide pas
  quand le poser : c'est la fonctionnalité des étapes qui le fait, pendant la relecture.
  Voir [`EditLock`](/fr/reference/api/features/editing/interfaces/editlock/).
- **Actions de fichier.** L'interface ne connaît aucun format de fichier. Chaque
  fonctionnalité branche son action dans la barre supérieure par
  [`FileActions`](/fr/reference/api/features/shell/type-aliases/fileactions/) ;
  `src/App.tsx` fait le branchement.
- **Design tokens.** Les couleurs, y compris celles de la scène 3D, sont lues dans
  `src/styles/tokens.css`. Les réglages numériques du rendu sont dans
  `src/features/viewport/render-config.ts`, chacun avec sa justification.
- **Politique de sécurité du contenu.** Les builds de production portent une politique
  dans leur page d'entrée ; le serveur de développement n'en a pas. Zod est configuré
  pour ne pas compiler ses schémas, ce que la politique refuserait.
- **Hors ligne.** Le service worker met en cache tous les fichiers du build et ne prend
  jamais la main sur une page ouverte de lui-même : voir
  [`startOfflineSupport`](/fr/reference/api/features/offline/functions/startofflinesupport/).

## Documentation du code

Chaque fichier commence par un en-tête qui dit de quoi il est responsable, et chaque
fonction a un commentaire TSDoc (ESLint l'impose). La référence de ce site est générée à
partir de ces commentaires : pour corriger la référence, corrigez le commentaire. Le
script Python suit le style de docstring Google, vérifié par Ruff ; sa référence est
[`voxel_studio_import`](/fr/reference/blender/voxel-studio-import/).
