---
title: Étapes de construction et relecture
description: Comment les voxels reçoivent leur étape de construction, comment passer à l'étape suivante, et comment la frise rejoue la construction.
---

Une étape de construction est un temps de la construction : les fondations, puis les
murs, puis le toit. Voxel Studio enregistre l'étape de chaque voxel, rejoue les étapes
dans l'éditeur et les écrit dans l'export `.glb`, où Blender fait de chaque étape un
moment de l'animation.

## Comment un voxel reçoit son étape

- Une nouvelle scène commence à l'étape 1. Chaque voxel ajouté reçoit l'**étape en
  cours**.
- Peindre et Remplissage changent la couleur d'un voxel et gardent son étape.
- Supprimer retire le voxel, avec son étape.

## Passer à l'étape suivante

Appuyez sur `N`, ou cliquez sur « Étape suivante » à droite de la frise. Une nouvelle
étape est créée après la dernière et devient l'étape en cours : les voxels posés ensuite
la portent.

Une nouvelle étape est refusée, avec un message, quand :

- l'étape en cours ne contient encore aucun voxel. Une étape vide serait un temps mort
  dans l'animation, et deux appuis sur `N` par accident décaleraient toutes les étapes
  suivantes ;
- la frise rejoue la construction ou affiche une étape antérieure ;
- la scène a déjà 65 535 étapes, le maximum qu'un voxel peut stocker.

Créer une étape ne fait pas partie de l'historique d'annulation. Si vous annulez ou
supprimez tous les voxels d'une étape, l'étape reste, vide ; l'export `.glb` saute les
étapes vides.

:::note
Dans cette version, une scène ne se modifie que sur sa dernière étape. Vous ne pouvez pas
revenir ajouter des voxels à une étape antérieure.
:::

## La frise

La frise est le bandeau en bas de l'éditeur.

| Partie                     | Ce qu'elle affiche                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Transport, à gauche        | « Aller au début », « Reculer d'une étape », « Lire » ou « Pause », « Avancer d'une étape », « Aller à la fin », « Vitesse de lecture » |
| Rangée d'étapes, au milieu | Un bloc par étape, avec son numéro et une jauge de ses voxels                                                                           |
| Ligne d'état               | L'étape affichée, le nombre d'étapes et les voxels affichés, par exemple « Étape 2 / 7 · 34 voxels »                                    |
| « Étape suivante »         | Crée l'étape suivante (`N`)                                                                                                             |

Dans la rangée :

- l'étape en cours, où vont les nouveaux voxels, porte la mention « En cours » ;
- un repère au-dessus d'un bloc est la tête de lecture : la vue 3D montre la scène
  jusqu'à cette étape, et les blocs suivants sont atténués ;
- une étape vide a une bordure en pointillés.

Cliquez sur un bloc pour afficher la scène telle qu'elle était à la fin de cette étape.

## Rejouer la construction

« Lire » joue les étapes l'une après l'autre jusqu'à la dernière. La lecture part de
l'étape affichée, ou de l'étape 1 quand la dernière étape est affichée. Une scène d'une
seule étape n'a rien à jouer.

À la vitesse 1×, chaque étape reste une demi-seconde à l'écran. C'est le rythme de
l'animation Blender avec son réglage par défaut, 12 images par étape à 24 images par
seconde : la relecture donne un aperçu du rythme final. « Vitesse de lecture » propose la
moitié et le double.

Quand la frise a le focus clavier :

| Touches        | Action                                    |
| -------------- | ----------------------------------------- |
| `Espace`       | Lire ou mettre en pause la relecture      |
| `←` `→`        | Afficher l'étape précédente ou suivante   |
| `Début`, `Fin` | Afficher la première ou la dernière étape |

La relecture fonctionne aussi dans l'[aperçu maquette](/fr/guides/maquette-preview/) : un
voxel masqué par la relecture ne projette pas d'ombre.

## L'édition est bloquée pendant la relecture

Pendant que la relecture joue, ou qu'elle est arrêtée sur une étape avant la dernière, la
scène ne peut pas être modifiée : les outils, annuler, rétablir et « Étape suivante »
sont désactivés, et leur infobulle dit pourquoi.

| Situation                         | Message                                                 | Quoi faire                                                                          |
| --------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| La relecture joue                 | « Arrêtez la lecture pour modifier la scène. »          | Cliquer sur « Aller à la fin », ou laisser la relecture atteindre la dernière étape |
| Une étape antérieure est affichée | « Revenez à la dernière étape pour modifier la scène. » | Cliquer sur « Aller à la fin »                                                      |

## Où vont les étapes

| Fichier      | Étapes                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `.voxstudio` | Conservées : chaque voxel est enregistré avec son étape                                                  |
| `.glb`       | Conservées : un maillage par étape qui contient des voxels                                               |
| `.vox`       | Perdues : le format n'a pas de place pour elles. Un modèle `.vox` importé arrive entièrement à l'étape 1 |

[Fichiers](/fr/guides/files/) décrit chaque format ;
[De l'éditeur à Blender](/fr/guides/blender/) montre ce que deviennent les étapes.
