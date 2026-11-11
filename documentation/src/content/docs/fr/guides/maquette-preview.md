---
title: Aperçu maquette et capture PNG
description: Afficher la scène comme une maquette posée sur une table, avec ombres douces, occlusion ambiante et biseaux, et la capturer en image PNG.
---

La vue 3D a deux modes de rendu. Le mode édition, par défaut, est réglé pour la vitesse.
L'aperçu maquette montre la scène comme une petite maquette posée sur une table en bois,
pour la juger avant de passer à Blender et pour en capturer une image.

## Passer à l'aperçu

Activez « Aperçu maquette » dans la barre supérieure. Désactivez-le pour revenir au mode
édition. L'édition fonctionne dans les deux modes, et le mode est conservé quand vous
ouvrez une autre scène.

|                    | Mode édition                           | Aperçu maquette                                   |
| ------------------ | -------------------------------------- | ------------------------------------------------- |
| Table              | Grille et emprise de la scène visibles | Table unie, sans grille                           |
| Ombres             | Aucune                                 | Ombres douces projetées par la lumière principale |
| Occlusion ambiante | Légère, aux coins des voxels voisins   | La même, plus une occlusion calculée sur l'image  |
| Arêtes des voxels  | Nettes                                 | Biseautées : la lumière accroche les arêtes       |

Le biseau est un effet d'éclairage : la forme des voxels et la silhouette du modèle ne
changent pas. Les deux modes utilisent le tone mapping AgX, pour que les couleurs soient
proches du rendu final.

## Quand l'aperçu est indisponible

L'aperçu a besoin d'une capacité de rendu que certaines cartes graphiques ou certains
navigateurs n'ont pas, et il peut aussi échouer au démarrage. L'interrupteur revient
alors sur arrêt et est désactivé ; son infobulle donne la raison, et un message la dit
une fois :

| Raison affichée après « Indisponible : »                                           | Signification                                |
| ---------------------------------------------------------------------------------- | -------------------------------------------- |
| « cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision » | Une capacité de rendu nécessaire est absente |
| « l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur »        | L'aperçu a échoué à son démarrage            |
| « l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur »     | L'aperçu a échoué pendant qu'il tournait     |

Le mode édition continue de fonctionner dans tous les cas.

## Capturer un PNG

« Capture PNG » télécharge une image de la vue 3D, nommée d'après la scène.

- L'image est toujours rendue comme l'aperçu maquette, même quand le mode édition est à
  l'écran ; l'écran ne change pas.
- Elle montre la scène depuis la caméra actuelle, à l'étape affichée par la frise, sans
  la grille, le curseur de survol, les plans de symétrie ni l'interface.
- La flèche à côté du bouton, « Taille de la capture », propose deux tailles :

| Élément du menu           | Taille de l'image                            |
| ------------------------- | -------------------------------------------- |
| « ×1 · taille de la vue » | Les pixels de la vue 3D. Identique au bouton |
| « ×2 · double taille »    | Deux fois plus de pixels sur chaque côté     |

Une image de plus de 16 mégapixels (4096 × 4096), ou plus grande que ce que la carte
graphique peut dessiner, est réduite ; ses proportions sont conservées. Le message donne
la taille finale, par exemple « « Coupe de route.png » capturé · 2496 × 1512 px ».

Quand l'aperçu est indisponible, la capture est faite avec le rendu du mode édition, sur
une table unie, et le message le dit.

Pour capturer un moment de la construction, affichez d'abord son étape dans la frise :
voir [Étapes de construction et relecture](/fr/guides/build-steps/#la-frise).
