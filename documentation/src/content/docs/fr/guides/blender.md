---
title: De l'éditeur à Blender
description: Exporter une scène avec ses étapes de construction et laisser le script d'import pour Blender 5.1 créer l'animation de construction et l'objet vide VS_Target.
---

Le script `blender/voxel_studio_import.py` importe un `.glb` exporté par Voxel Studio et
fait de son ordre de construction une animation :

- chaque étape de construction apparaît, en grandissant de l'échelle 0 à 1, quand vient
  son tour ;
- un objet vide nommé `VS_Target` se place au centre de chaque étape quand l'étape
  commence. Attachez-y votre propre modèle de main, par parentage ou avec une contrainte.
  Le script ne fournit et n'anime aucun modèle de main.

Le script est testé avec **Blender 5.1** (5.1.1). Les versions antérieures ne sont pas
vérifiées : l'interface d'animation qu'il utilise a changé entre Blender 4 et 5.

## Le parcours complet

1. Dans l'éditeur, choisissez « Exporter > .glb avec étapes ». [Fichiers](/fr/guides/files/#export-pour-blender-glb)
   décrit ce que contient le fichier.
2. Dans Blender, lancez le script sur ce fichier, comme add-on ou en ligne de commande.
3. Lisez l'animation, puis attachez votre modèle de main à `VS_Target`.

## Installer comme add-on

1. Dans Blender, ouvrez `Edit > Preferences > Add-ons`.
2. Ouvrez le menu en haut à droite du panneau (flèche vers le bas) et choisissez
   `Install from Disk...`.
3. Choisissez `voxel_studio_import.py` et activez « Voxel Studio Import » s'il ne l'est
   pas déjà.

Utilisez ensuite `File > Import > Voxel Studio (.glb)`, choisissez le fichier, et réglez
les options dans le panneau latéral du sélecteur de fichiers.

## Lancer sans installer

Depuis l'onglet **Scripting** : ouvrez `voxel_studio_import.py` dans l'éditeur de texte
et cliquez sur `Run Script`. Le sélecteur de fichiers de l'import s'ouvre.

En **ligne de commande**, Blender s'ouvre sur la scène animée :

```bash
blender --python blender/voxel_studio_import.py -- --input scene.glb --frames-per-step 12
```

Avec `--background`, le code de sortie est 0 en cas de succès, 1 si le fichier est rejeté
et 2 si les arguments sont invalides. Le script n'enregistre pas le fichier `.blend`.

Sous Windows, si `blender` n'est pas dans le `PATH`, utilisez le chemin complet de
`blender.exe`.

## Options

| Option de l'add-on  | Ligne de commande       | Défaut      | Rôle                                                                     |
| ------------------- | ----------------------- | ----------- | ------------------------------------------------------------------------ |
| Frames per Step     | `--frames-per-step`     | 12          | Nombre d'images que met chaque étape à apparaître ; 1 ou plus            |
| One Object per Step | `--one-object-per-step` | désactivée  | Garder chaque étape entière : voir [Morceaux séparés](#morceaux-séparés) |
| (fichier choisi)    | `--input`               | obligatoire | Chemin du `.glb` exporté par Voxel Studio                                |

## Ce que crée l'import

| Dans le fichier Blender                  | Description                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Collection `Voxel Studio`                | Contient les objets d'étape et `VS_Target`                                                                        |
| Objets `step_0001`, `step_0002`…         | Un par étape, nommé d'après son numéro d'étape, avec la propriété personnalisée `step`                            |
| Objets `step_0006_001`, `step_0006_002`… | Les morceaux d'une étape faite de plusieurs morceaux séparés                                                      |
| Matériau `voxel_vertex_colors`           | Un seul, partagé par toutes les étapes : mat, non métallique, sa couleur de base lue dans les couleurs par sommet |
| Objet vide `VS_Target`                   | Une image clé de position par étape, au centre de l'étape entière, à l'image de début de l'étape                  |
| Plage d'images de la scène               | De l'image 1 à la fin de la dernière étape ; l'image courante est mise à 1                                        |

Les matériaux et les images décrits par le fichier ne sont pas conservés : seuls sa
géométrie, ses couleurs par sommet et ses numéros d'étape le sont.

### Rythme

L'animation commence à l'image 1. L'étape de rang `n` commence à l'image
`1 + frames_per_step × (n − 1)` :

| Images par étape | Étape 1 | Étape 2 | Étape 3 | Dernière image pour 3 étapes |
| ---------------- | ------- | ------- | ------- | ---------------------------- |
| 12               | 1       | 13      | 25      | 37                           |
| 24               | 1       | 25      | 49      | 73                           |

- Avant son début, une étape est à l'échelle 0 et masquée dans la vue et dans les rendus.
  La toute première image de l'animation ne montre donc rien.
- Elle grandit ensuite de l'échelle 0 à 1 sur `frames_per_step` images, vite puis en se
  posant, sans dépassement.
- Elle reste visible ensuite.
- Entre deux images clés, `VS_Target` se déplace en douceur vers l'étape suivante.

Les étapes sont planifiées par rang, pas par numéro. Un fichier avec les étapes 1, 4 et 9
les joue à la suite aux images 1, 13 et 25 avec 12 images par étape : il n'y a pas de
pause pour les étapes manquantes. Les noms d'objet gardent le vrai numéro d'étape
(`step_0009`).

### Morceaux séparés

Une étape contient souvent des parties qui ne se touchent pas : les deux bordures d'une
route, une rangée de poteaux, les fenêtres d'un mur. Animées comme un seul objet, ces
parties arriveraient du centre de l'étape en traversant le modèle. L'import crée donc un
objet par morceau, et chaque morceau grandit depuis son propre centre.

- Des parties reliées par une face, le long d'une arête ou par un seul coin forment un
  seul morceau. Deux parties ne sont des morceaux séparés que s'il y a un vide entre
  elles.
- Seules comptent les faces que contient le fichier. L'éditeur n'écrit pas les faces
  cachées par une étape antérieure : une colonne qui traverse un plancher antérieur fait
  donc deux morceaux, un au-dessus et un en dessous ; il en va de même de l'extérieur et
  de l'intérieur d'une forme creuse fermée.
- Tous les morceaux d'une étape commencent et finissent aux mêmes images. Le nombre et
  l'ordre des étapes, la durée de l'animation et `VS_Target` ne dépendent pas des
  morceaux.
- Une étape d'un seul morceau garde le nom simple `step_0006`.

Une étape de plus de **256 morceaux** reste un seul objet, qui grandit depuis le centre
de l'étape, et un avertissement nomme l'étape. C'est le cas des voxels dispersés, par
exemple un modèle `.vox` importé, qui arrive entièrement à l'étape 1. Pour animer ces
morceaux un par un, répartissez-les sur plusieurs étapes dans l'éditeur.

« One Object per Step » (`--one-object-per-step`) désactive tout cela : chaque étape est
un seul objet, qui grandit depuis le centre de l'étape.

### Importer à nouveau

Une scène Blender contient un seul modèle Voxel Studio. Importer à nouveau remplace
l'import précédent au lieu de le dupliquer :

- les objets d'étape sont supprimés et remplacés par les nouveaux ;
- `VS_Target` est conservé et seule son animation est refaite : ce que vous y avez
  attaché reste attaché ;
- le matériau `voxel_vertex_colors` est conservé, avec les réglages que vous avez
  changés ;
- les autres objets que vous avez mis dans la collection ne sont pas touchés.

Les modifications faites à la main sur les objets d'étape eux-mêmes (images clés
supplémentaires, modificateurs) sont perdues.

## Fichiers rejetés

Le fichier est vérifié avant que la scène soit modifiée. S'il est rejeté, une erreur
explique pourquoi et le fichier Blender reste tel qu'il était, import précédent compris.
Un fichier est rejeté quand :

- il n'existe pas ou n'est pas un fichier glTF lisible ;
- aucun objet n'a de propriété `step` : il n'a pas été exporté par Voxel Studio ;
- un `step` n'est pas un entier positif, ou deux objets portent la même étape ;
- le nombre d'images par étape est inférieur à 1 ;
- l'animation finirait après l'image 1 048 574, la dernière image d'une scène Blender.
  L'erreur donne le plus grand nombre d'images par étape qui convient au fichier.

Les objets du fichier sans propriété `step` ne sont pas importés.

## Référence

Les fonctions du script sont décrites dans la
[référence de `voxel_studio_import`](/fr/reference/blender/voxel-studio-import/).
`blender/README.md`, dans le dépôt, donne les mêmes instructions à côté du script.
