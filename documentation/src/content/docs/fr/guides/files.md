---
title: Fichiers
description: Le fichier projet .voxstudio, l'import et l'export des fichiers MagicaVoxel .vox, et ce que contient l'export .glb.
---

Voxel Studio lit et écrit trois sortes de fichiers. Seul le fichier projet conserve tout.

| Fichier      | Bouton                                 | Garde les couleurs | Garde les étapes de construction | Sert à                           |
| ------------ | -------------------------------------- | ------------------ | -------------------------------- | -------------------------------- |
| `.voxstudio` | « Ouvrir », « Enregistrer »            | Oui                | Oui                              | Fichiers de travail de l'éditeur |
| `.vox`       | « Importer .vox », « Exporter > .vox » | Oui                | Non                              | Échange avec MagicaVoxel         |
| `.glb`       | « Exporter > .glb avec étapes »        | Oui                | Oui                              | Animation dans Blender           |

Les fichiers portent le nom de la scène : une scène nommée « Coupe de route » est
enregistrée sous `Coupe de route.voxstudio`. Les caractères qu'un système de fichiers
refuse sont remplacés par `-`.

Chaque fichier ouvert est vérifié entièrement avant que la scène en cours soit touchée.
Un fichier refusé affiche un message qui dit pourquoi, et la scène que vous étiez en
train de modifier reste telle quelle. Quand la scène en cours a des modifications non
enregistrées dans un fichier projet, le navigateur demande une confirmation avant qu'un
fichier la remplace.

## Fichier projet (`.voxstudio`)

« Enregistrer » (`Ctrl+S`) télécharge la scène dans un fichier `.voxstudio`. « Ouvrir »
(`Ctrl+O`) en ouvre un. La scène revient à l'identique : voxels, couleurs, étapes de
construction et nom.

À côté du nom de la scène, la barre supérieure indique si la scène a des modifications
depuis le dernier enregistrement dans un fichier : « Enregistré » ou « Modifications non
enregistrées ». Cet état concerne le fichier projet. La scène est aussi sauvegardée dans
le navigateur, sans intervention : voir
[Sauvegarde, hors ligne et confidentialité](/fr/guides/saving-and-offline/).

### Format

Un fichier projet est un document JSON.

| Champ         | Contenu                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `version`     | Version du format, `1`. Un fichier d'une autre version est refusé                                     |
| `name`        | Nom de la scène ; facultatif                                                                          |
| `size`        | `x`, `y`, `z` : taille de la grille en voxels, 1 à 256 par axe                                        |
| `palette`     | Les 255 couleurs en 1020 nombres de 0 à 255 : rouge, vert, bleu, alpha de la couleur 1, puis de la 2… |
| `currentStep` | Étape donnée aux nouveaux voxels, 1 à `stepCount`                                                     |
| `stepCount`   | Nombre d'étapes de construction, 1 à 65535                                                            |
| `voxels`      | Les voxels, en une seule chaîne base64                                                                |

Une fois décodé, `voxels` est une liste d'enregistrements de 6 octets, sans ordre
particulier :

| Octets | Contenu                                        |
| ------ | ---------------------------------------------- |
| 0      | `x`                                            |
| 1      | `y` (hauteur)                                  |
| 2      | `z`                                            |
| 3      | Index de couleur, 1 à 255                      |
| 4–5    | Étape de construction, 16 bits, petit-boutiste |

`currentStep` est vérifié mais n'est pas conservé à la lecture : l'éditeur ne modifie que
la dernière étape, donc une scène ouverte démarre toujours avec son étape en cours sur la
dernière.

Un fichier est refusé quand il n'est pas du JSON, qu'il lui manque un champ, qu'il a une
autre version, qu'il déclare une taille hors de 1 à 256, ou qu'il contient un voxel hors
de la grille, de couleur 0, d'une étape hors du nombre d'étapes, ou deux fois à la même
position. Les fichiers de plus de 128 Mio sont refusés sans être lus. Les règles exactes
sont celles de
[`parseProject`](/fr/reference/api/features/storage/functions/parseproject/).

## Fichier MagicaVoxel (`.vox`)

### Import

« Importer .vox » ouvre un fichier `.vox` comme une nouvelle scène, nommée d'après le
fichier.

- Seul le premier modèle du fichier est lu. Quand le fichier en contient plusieurs, un
  message dit combien et précise que seul le premier a été importé.
- Seuls la taille, les voxels et la palette sont lus (blocs `SIZE`, `XYZI` et `RGBA`). Le
  graphe de scène, les calques et les matériaux sont ignorés. Un fichier sans palette
  reçoit la palette par défaut du format.
- Tous les voxels arrivent à l'étape 1 : le format n'a pas d'étapes de construction.
- Un modèle `.vox` a son axe Z vers le haut ; l'éditeur a son axe Y vers le haut. Le
  modèle est tourné, pas inversé en miroir.
- Les fichiers de plus de 128 Mio sont refusés, comme les modèles de plus de 256 voxels
  sur un axe.

La scène importée est marquée comme non enregistrée : enregistrez-la en `.voxstudio` pour
garder les étapes que vous lui ajoutez.

### Export

« Exporter > .vox » télécharge la scène dans un fichier `.vox` (version 150 du format)
fait d'un seul modèle avec sa palette. Les étapes de construction ne sont pas écrites ;
quand la scène a plus d'une étape, le message le dit. L'export ne marque pas la scène
comme enregistrée.

Une scène vide n'exporte rien : un message indique « La scène est vide : rien à
exporter. »

## Export pour Blender (`.glb`)

« Exporter > .glb avec étapes » télécharge un fichier glTF binaire destiné au
[script d'import Blender](/fr/guides/blender/). Le message donne le nombre d'étapes
écrites.

### Ce que contient le fichier

| Élément              | Contenu                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nœuds                | Un maillage par étape de construction qui contient des voxels, nommé `step_0001`, `step_0002`… d'après le vrai numéro d'étape                              |
| `extras.step`        | Sur chaque nœud : le numéro de l'étape. Blender l'importe comme propriété personnalisée `step`                                                             |
| Unité                | 1 voxel = 0,01 m : un modèle de 64 voxels est une maquette de 64 cm                                                                                        |
| Axes                 | Ceux de glTF, y vers le haut. Blender convertit à l'import : glTF `(x, y, z)` devient Blender `(x, -z, y)`                                                 |
| Origine              | Centre de l'emprise de la grille, sur son sol. Elle dépend de la taille de la grille, pas de la position des voxels                                        |
| Position du nœud     | Le centre de la boîte englobante de l'étape ; les sommets lui sont relatifs, donc mettre un nœud à l'échelle fait grandir l'étape depuis son propre centre |
| Couleurs             | Attribut de sommet `COLOR_0`, RVB linéaire. Un seul matériau partagé, `voxel_vertex_colors`, mat et non métallique                                         |
| `extras` de la scène | `voxelSize` (mètres), `stepCount` (étapes vides comprises), `formatVersion` (`1`), `generator`                                                             |

Les étapes sans voxel ne sont pas écrites : les numéros d'étape peuvent donc avoir des
trous (`step_0001`, `step_0004`).

### Faces fusionnées

Chaque étape est maillée séparément. Les faces coplanaires de même couleur sont
fusionnées en rectangles les plus grands possibles : un mur plein de 10 × 10 × 1 voxels,
d'une seule couleur et d'une seule étape, fait 12 triangles. Une face cachée par un voxel
de la même étape ou d'une étape antérieure n'est pas écrite.

### Grandes scènes

Le maillage se fait d'un seul bloc et bloque la page pendant sa durée. Une scène faite de
centaines de milliers de voxels isolés donne un fichier très volumineux : voir
[Limites connues](/fr/known-limits/#grandes-scènes).

Une scène vide n'exporte rien : un message indique « La scène est vide : rien à
exporter. »
