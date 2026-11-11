---
title: Visite de l'éditeur
description: L'écran de Voxel Studio, ses outils, la palette, la symétrie, annuler et rétablir, et la caméra à la souris et au clavier.
---

Cette page fait le tour de l'éditeur : où se trouvent les choses, ce que fait chaque
outil et comment déplacer la caméra. Les libellés sont cités en français, tels que
l'interface les affiche.

## L'écran

| Zone             | Où     | Ce qu'elle contient                                                                                                                                                                            |
| ---------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Barre supérieure | Haut   | Nom de la scène et état d'enregistrement, « Nouveau », « Ouvrir », « Enregistrer », « Importer .vox », « Exporter », annuler et rétablir, « Aperçu maquette », « Capture PNG », « Raccourcis » |
| Barre d'outils   | Gauche | Ajouter, Supprimer, Peindre, Boîte, Remplissage, puis la commande de symétrie                                                                                                                  |
| Vue 3D           | Centre | La scène sur sa table, le curseur de survol, et une indication qui dit ce que fait un clic avec l'outil actif                                                                                  |
| Panneau palette  | Droite | Les couleurs de la scène et l'éditeur de la couleur active                                                                                                                                     |
| Frise            | Bas    | Les étapes de construction et leur relecture : voir [Étapes de construction et relecture](/fr/guides/build-steps/)                                                                             |

Sous 1280 px de largeur de fenêtre, les boutons de la barre supérieure n'affichent que
leur icône ; leur nom est dans l'infobulle. Sous 1024 px, un message remplace l'éditeur :
il lui faut un écran large, une souris et un clavier. Sans WebGL 2, un message remplace
aussi l'éditeur.

## Créer une scène

« Nouveau » (`Ctrl+Alt+N`) ouvre le dialogue « Nouvelle scène » :

- « Nom » : le nom de la scène, qui sert aussi à nommer les fichiers enregistrés et
  exportés.
- « Largeur (X) », « Hauteur (Y) » et « Profondeur (Z) » : la taille de la grille, de 1 à
  256 voxels par axe, 32 par défaut. Trois boutons remplissent 32³, 64³ et 128³.
- « Créer la scène » crée une scène vide avec la palette par défaut. Le bouton est
  désactivé tant qu'une taille est invalide.

Quand la scène en cours a des modifications non enregistrées dans un fichier, le dialogue
le signale et propose « Enregistrer d'abord ».

La taille d'une scène ne se change pas ensuite, son nom non plus.

## Outils

Un seul outil est actif à la fois. Choisissez-le dans la barre d'outils ou avec sa
touche.

| Outil       | Touche | Ce que fait un clic gauche                                                                   |
| ----------- | ------ | -------------------------------------------------------------------------------------------- |
| Ajouter     | `A`    | Ajoute un voxel de la couleur active contre la face visée, ou sur le sol de la grille        |
| Supprimer   | `E`    | Supprime le voxel visé                                                                       |
| Peindre     | `P`    | Donne la couleur active au voxel visé ; le voxel garde son étape de construction             |
| Boîte       | `B`    | Glisser entre deux coins crée un pavé plein de la couleur active                             |
| Remplissage | `R`    | Repeint le voxel visé et tous les voxels de la même couleur qui lui sont reliés par une face |

- **Glisser** avec Ajouter, Supprimer ou Peindre enchaîne les modifications. Un glisser
  est une seule action : il s'annule en une fois.
- **Curseur de survol** : avant le clic, un voxel translucide montre la case sur laquelle
  l'outil va agir. Avec Supprimer, le voxel sur le point d'être supprimé est entouré de
  la couleur de suppression.
- **Boîte** : rien n'est écrit avant le relâchement du bouton. Chaque coin est la case
  qu'Ajouter remplirait sous le pointeur : glisser sur le sol donne une dalle d'un voxel
  de haut, et relâcher contre des voxels existants relève le coin opposé. L'indication en
  bas de la vue affiche les dimensions de la boîte. `Échap` annule la boîte en cours de
  glisser. Une boîte qui dépasse de la grille ne garde que la partie située dedans. Une
  boîte de plus de 262 144 cases (64³), images miroir comprises, ne crée rien, et un
  message le dit.
- **Remplissage** ne change que les couleurs : les voxels gardent leur étape de
  construction.
- **Pipette** : `Alt` + clic gauche prend la couleur du voxel visé comme couleur active,
  quel que soit l'outil actif.

Les nouveaux voxels reçoivent toujours l'étape en cours. Les outils sont désactivés
pendant que la frise rejoue la construction ou affiche une étape antérieure : voir
[Étapes de construction et relecture](/fr/guides/build-steps/#lédition-est-bloquée-pendant-la-relecture).

## Palette

Une scène a 255 couleurs, affichées dans une grille de 16 colonnes dans l'ordre de leur
index (celui du format `.vox`).

- Cliquez sur une couleur pour en faire la couleur active. Au clavier, la grille est un
  seul arrêt de tabulation : les flèches s'y déplacent, `Entrée` ou `Espace` choisit.
- Sous la grille, la couleur active affiche son numéro et son code hexadécimal.
  « Modifier » ouvre le sélecteur de couleur du navigateur ; « Code hexadécimal » accepte
  un code comme `#8F6A4B`.
- Modifier une couleur change tous les voxels qui l'utilisent : un voxel stocke l'index
  de sa couleur, pas la couleur elle-même.

## Symétrie

Le dernier bouton de la barre d'outils ouvre le menu des trois axes de symétrie : « Axe
X · gauche ↔ droite », « Axe Y · haut ↔ bas » et « Axe Z · avant ↔ arrière ». Chaque axe
s'active ou se coupe séparément, et plusieurs peuvent être actifs ensemble. `S` active ou
coupe l'axe X.

- Le plan de symétrie d'un axe se trouve au centre de la grille. Tant qu'un axe est
  actif, une feuille translucide montre où il est.
- Ajouter, Supprimer, Peindre et Boîte agissent sur la case visée et sur ses images
  miroir. Les voxels reflétés font partie de la même action : une seule annulation les
  retire ensemble.
- Remplissage n'est jamais reflété : repeignez un modèle symétrique d'un clic de chaque
  côté.

## Annuler et rétablir

| Action   | Touches                  |
| -------- | ------------------------ |
| Annuler  | `Ctrl+Z`                 |
| Rétablir | `Ctrl+Y` ou `Ctrl+Maj+Z` |

Sous macOS, Commande remplace Ctrl. L'historique garde les 100 dernières actions, dans la
limite de deux millions de voxels modifiés au total ; au-delà, les actions les plus
anciennes sont oubliées.

L'annulation ne concerne que les voxels. Créer une étape de construction n'est pas une
action de l'historique : annuler retire les voxels d'une étape, jamais l'étape elle-même.

## Caméra

La caméra tourne autour de la scène et ne passe jamais sous la table.

| Mouvement                  | Souris                                           | Clavier, quand la vue 3D a le focus |
| -------------------------- | ------------------------------------------------ | ----------------------------------- |
| Tourner autour de la scène | Clic droit glissé                                | Flèches                             |
| Déplacer la vue            | Clic milieu glissé, ou `Maj` + clic droit glissé | `Maj` + flèches                     |
| Zoomer                     | Molette                                          | `+` et `−`                          |

Un appui sur une flèche fait tourner la caméra de 15 degrés. Poser des voxels demande la
souris : il n'y a pas d'équivalent clavier pour viser une case.

## Messages

Les messages apparaissent en bas à droite de la vue 3D. Une confirmation disparaît toute
seule ; une erreur reste jusqu'à ce que vous la fermiez et dit quoi faire ensuite.

[Raccourcis clavier](/fr/guides/keyboard-shortcuts/) liste toutes les touches sur une
page.
