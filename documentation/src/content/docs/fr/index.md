---
title: Voxel Studio
description: Un éditeur de voxels dans le navigateur, qui retient l'ordre de construction d'un modèle et l'exporte vers Blender sous forme d'animation de construction.
---

Voxel Studio est un éditeur de voxels qui fonctionne dans le navigateur et retient l'ordre
dans lequel vous construisez. Chaque voxel porte le numéro de l'**étape de construction**
où il a été posé. L'export `.glb` conserve ces étapes, et un script pour Blender 5.1 en
fait une animation de construction.

L'éditeur est en ligne : [Essayer l'éditeur](https://enzotekrennes.github.io/voxel-studio/).

![Voxel Studio rejoue une coupe de route sur sa frise : les douze étapes de construction apparaissent une à une, la caméra tourne autour du modèle terminé, puis l'aperçu maquette ajoute des ombres douces et des biseaux](../../../../../.github/assets/editor.gif)

## Ce qu'il fait

- Construire une scène jusqu'à 256 voxels par axe avec les outils Ajouter, Supprimer,
  Peindre, Boîte et Remplissage, une pipette, la symétrie et une palette de 255 couleurs.
  Chaque action s'annule.
- Appuyer sur `N` pour commencer l'étape de construction suivante. La frise rejoue la
  construction étape par étape.
- Enregistrer et ouvrir des fichiers projet (`.voxstudio`), importer et exporter des
  fichiers MagicaVoxel (`.vox`), exporter en `.glb` avec un maillage par étape.
- Passer à l'aperçu maquette (table, ombres douces, occlusion ambiante, biseaux) et le
  capturer en PNG.
- Continuer hors ligne : une fois chargé, l'éditeur se recharge sans réseau.
- Dans Blender 5.1, le script d'import fait apparaître chaque étape dans l'ordre et anime
  un objet vide nommé `VS_Target`, qui se déplace d'étape en étape.

![Le même modèle rendu dans Blender après le passage du script d'import](../../../../../.github/assets/blender-render.png)

## À qui il s'adresse

- Aux personnes qui construisent des modèles en voxels et veulent leur construction en
  animation, sans refaire l'ordre de construction à la main dans Blender.
- Aux curieux : l'éditeur est un site statique, sans compte ni serveur. Rien de ce que
  vous construisez ne quitte votre machine.

L'interface de l'éditeur est en français. Cette documentation cite ses libellés tels
qu'ils s'affichent (« Exporter », « Aperçu maquette », « Étape suivante »).

## Ce qu'il vous faut

- Un écran d'au moins 1024 px de large, une souris et un clavier.
- Un navigateur avec WebGL 2 et l'accélération matérielle. L'éditeur est testé sous
  Chromium.
- Blender 5.1 pour l'animation ; les versions antérieures ne sont pas vérifiées.

## Par où continuer

| Vous voulez                                      | Lisez                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| Utiliser l'éditeur sans rien installer           | [Essayer l'éditeur](https://enzotekrennes.github.io/voxel-studio/) |
| Lancer l'éditeur sur votre machine               | [Démarrage](/fr/getting-started/)                                  |
| Découvrir les outils, la palette et la caméra    | [Visite de l'éditeur](/fr/guides/editor/)                          |
| Comprendre les étapes et la relecture            | [Étapes de construction et relecture](/fr/guides/build-steps/)     |
| Enregistrer, importer et exporter                | [Fichiers](/fr/guides/files/)                                      |
| Obtenir l'animation de construction dans Blender | [De l'éditeur à Blender](/fr/guides/blender/)                      |
| Publier l'éditeur                                | [Déploiement](/fr/deployment/)                                     |
| Modifier le code                                 | [Architecture](/fr/architecture/) et [Tests](/fr/testing/)         |
| Savoir ce qui n'est pas couvert                  | [Limites connues](/fr/known-limits/)                               |
