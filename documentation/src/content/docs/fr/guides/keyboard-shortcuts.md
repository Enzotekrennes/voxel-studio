---
title: Raccourcis clavier
description: Tous les raccourcis clavier et gestes de souris de l'éditeur, tels que les liste son dialogue « Raccourcis ».
---

Dans l'éditeur, appuyez sur `?` ou cliquez sur le bouton clavier de la barre supérieure
pour ouvrir le dialogue « Raccourcis ». Les tableaux ci-dessous reprennent ses groupes, sous
les mêmes titres. La deuxième colonne donne les touches telles que le dialogue les écrit.

- Les lettres fonctionnent en majuscules comme en minuscules.
- Sous macOS, Commande remplace Ctrl.
- Les touches sont ignorées pendant la saisie dans un champ de texte, sauf les trois
  raccourcis du groupe « Fichier ».
- « vue 3D » et « frise » signifient que cette partie de l'éditeur doit avoir le focus
  clavier.

## Outils

| Touches | Dans le dialogue | Action                                                    |
| ------- | ---------------- | --------------------------------------------------------- |
| `A`     | A                | Ajouter : ajouter des voxels                              |
| `E`     | E                | Supprimer : supprimer des voxels                          |
| `P`     | P                | Peindre : peindre des voxels                              |
| `B`     | B                | Boîte : glisser pour créer un pavé plein                  |
| `R`     | R                | Remplissage : repeindre une zone contiguë de même couleur |
| `S`     | S                | Activer ou couper la symétrie sur l'axe X                 |
| `Échap` | Échap            | Annuler la boîte en cours de glisser                      |

## Fichier

| Touches      | Dans le dialogue | Action                                                          |
| ------------ | ---------------- | --------------------------------------------------------------- |
| `Ctrl+Alt+N` | Ctrl+Alt+N       | Nouvelle scène : ouvrir le dialogue d'une nouvelle scène        |
| `Ctrl+O`     | Ctrl+O           | Ouvrir : ouvrir un fichier `.voxstudio`                         |
| `Ctrl+S`     | Ctrl+S           | Enregistrer : enregistrer la scène dans un fichier `.voxstudio` |

## Édition

| Touches                  | Dans le dialogue     | Action   |
| ------------------------ | -------------------- | -------- |
| `Ctrl+Z`                 | Ctrl+Z               | Annuler  |
| `Ctrl+Y` ou `Ctrl+Maj+Z` | Ctrl+Y ou Ctrl+Maj+Z | Rétablir |

## Vue 3D

| Touches ou geste                                 | Dans le dialogue                     | Action                                          |
| ------------------------------------------------ | ------------------------------------ | ----------------------------------------------- |
| Clic gauche                                      | Clic gauche                          | Utiliser l'outil actif ; glisser pour enchaîner |
| `Alt` + clic gauche                              | Alt+clic gauche                      | Pipette : reprendre la couleur du voxel pointé  |
| Clic droit glissé                                | Clic droit glissé                    | Tourner autour de la scène                      |
| Clic milieu glissé, ou `Maj` + clic droit glissé | Clic milieu ou Maj+clic droit glissé | Déplacer la vue                                 |
| Molette                                          | Molette                              | Zoomer                                          |
| `←` `→` `↑` `↓` (vue 3D)                         | ← → ↑ ↓ (vue 3D)                     | Tourner autour de la scène                      |
| `Maj` + `←` `→` `↑` `↓` (vue 3D)                 | Maj+← → ↑ ↓ (vue 3D)                 | Déplacer la vue                                 |
| `+`, `−` (vue 3D)                                | +, − (vue 3D)                        | Zoomer ou dézoomer                              |

## Étapes

| Touches                | Dans le dialogue   | Action                                     |
| ---------------------- | ------------------ | ------------------------------------------ |
| `N`                    | N                  | Passer à l'étape suivante (nouvelle étape) |
| `Espace` (frise)       | Espace (frise)     | Lire ou mettre en pause la relecture       |
| `←` `→` (frise)        | ← → (frise)        | Afficher l'étape précédente ou suivante    |
| `Début`, `Fin` (frise) | Début, Fin (frise) | Afficher la première ou la dernière étape  |

## Aide

| Touches | Dans le dialogue | Action                  |
| ------- | ---------------- | ----------------------- |
| `?`     | ?                | Afficher les raccourcis |

## Se déplacer au clavier

`Tab` parcourt la barre supérieure, la barre d'outils, la vue 3D, la palette et la frise,
dans cet ordre. Le premier arrêt est un lien, « Aller au viewport », qui saute
directement à la vue 3D.

| Où             | Touches                  | Action                                       |
| -------------- | ------------------------ | -------------------------------------------- |
| Barre d'outils | `↑` `↓`                  | Passer d'un outil à l'autre                  |
| Palette        | `←` `→` `↑` `↓`          | Passer d'une couleur à l'autre               |
| Palette        | `Début`, `Fin`           | Aller au début ou à la fin de la ligne       |
| Palette        | `Ctrl+Début`, `Ctrl+Fin` | Aller à la première ou à la dernière couleur |
| Palette        | `Entrée` ou `Espace`     | Choisir la couleur                           |
| Dialogues      | `Échap`                  | Annuler et fermer                            |

La liste affichée par le dialogue est définie dans
[`SHORTCUT_GROUPS`](/fr/reference/api/features/shell/variables/shortcut_groups/).
