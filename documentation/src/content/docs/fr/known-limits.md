---
title: Limites connues
description: Ce que Voxel Studio ne fait pas, ce qui n'a pas été vérifié, et où les grandes scènes atteignent leurs limites.
---

Cette page liste ce dont on sait que cela ne fonctionne pas, n'est pas couvert ou n'a pas
été vérifié.

## Navigateur et matériel

- L'éditeur est vérifié sous Chromium seulement, avec une carte graphique. Firefox,
  Safari, les cartes graphiques intégrées, les machines à 8 Go de mémoire et les écrans à
  plus de 60 Hz ne sont pas vérifiés.
- Sans accélération matérielle, l'éditeur est trop lent dès 50 000 voxels.
- Il lui faut un écran d'au moins 1024 px de large, une souris et un clavier. Il n'y a
  pas de mise en page pour téléphone ou tablette.

## Édition

- Une scène ne se modifie que sur sa dernière étape de construction. Les étapes
  antérieures ne peuvent pas être modifiées.
- Les étapes de construction sont attribuées à la main ; il n'y a pas d'attribution
  automatique (par hauteur ou par couleur).
- Le nom et la taille d'une scène ne se changent pas après sa création.
- Remplissage n'est pas reflété par la symétrie.
- Il n'y a pas de gizmo d'axes dans la vue 3D.
- La frise est lente avec des centaines d'étapes.
- Les messages peuvent recouvrir l'indication d'outil dans une fenêtre de 1280 px de
  large.
- La confirmation demandée avant qu'un fichier remplace une scène non enregistrée est la
  boîte native du navigateur.

## Grandes scènes

L'éditeur est réglé pour rester fluide jusqu'à environ 200 000 voxels. Au-delà :

- un clic fait pendant que la sauvegarde automatique écrit peut mettre jusqu'à 50 ms à
  s'afficher ;
- la copie de secours faite à la fermeture de l'onglet ne tient plus au-delà d'environ
  650 000 voxels ;
- une scène de plus de 2,4 millions de faces visibles est refusée : voir
  [Scènes trop lourdes à afficher](/fr/guides/saving-and-offline/#scènes-trop-lourdes-à-afficher) ;
- l'export `.glb` d'une scène à cette limite (400 000 voxels isolés) pèse 403 Mo et
  demande environ 3,2 Go de mémoire.

## Sauvegarde

- Avec l'éditeur ouvert dans deux onglets, le dernier onglet qui sauvegarde écrase
  l'autre, sans prévenir.
- Une scène sauvegardée illisible, ou d'une version inconnue, est remplacée par une scène
  vide à la première modification.

## Fichiers

- Les fichiers `.vox` sont testés avec des fichiers générés, pas avec des fichiers
  produits par MagicaVoxel.
- Seul le premier modèle d'un fichier `.vox` est lu, et l'export `.vox` ne conserve pas
  les étapes de construction.

## Aperçu maquette

- La netteté de l'ombre change par paliers pendant la construction du modèle.
- Une trame peut apparaître sur un grand modèle vu de très près.

## Script Blender

- Une étape de plus de 256 morceaux séparés reste un seul objet, avec un avertissement.
- L'intérieur d'une forme creuse fermée compte comme un morceau à part.
- La première image de l'animation est vide.
- Il n'y a pas d'option pour enregistrer le fichier `.blend`.
- Les menus de l'add-on dans l'interface graphique et les rendus avec Cycles n'ont pas
  été vérifiés à la main.
- Seul Blender 5.1 est vérifié.

## Publication

- Le rechargement réseau coupé n'a pas été essayé sur le site publié. Les tests
  navigateur automatiques le couvrent sur le même chemin de base, pas sur le site réel.
- L'éditeur publié n'a été ouvert que sous Chromium.
- Une session ouverte n'apprend l'existence d'une nouvelle version qu'au rechargement de
  la page.
- Tous les sites d'un même compte GitHub partagent le stockage et le cache hors ligne de
  l'éditeur : voir
  [Une seule origine pour tous les sites d'un compte](/fr/deployment/#une-seule-origine-pour-tous-les-sites-dun-compte).

## Documentation

- Cette documentation n'est pas disponible hors ligne.
- Sa page « page introuvable » n'est pas servie par GitHub Pages : sur le site publié,
  une adresse inconnue sous `/docs/` reçoit la page 404 générique de GitHub Pages, pas
  celle de la documentation.
- Elle n'est pas vérifiée sous Firefox ni en largeur de téléphone.

## Tests

- La cause des tests navigateur qui avaient échoué au premier affichage est trouvée :
  l'attente du premier affichage de la vue 3D était limitée à 5 s dans les tests, et la
  première capture d'une page suit la charge du processeur. L'éditeur n'était pas en
  cause : la vue n'a jamais été vue vide.
- Cette attente est passée à 15 s, à cet endroit seulement (`FIRST_PAINT_TIMEOUT_MS` dans
  `e2e/support.ts`).
- Le démarrage à froid d'origine, le premier lancement après une longue inactivité de la
  machine, n'a pas pu être reproduit : 15 s est une marge raisonnée, pas une borne
  mesurée.
- Sous très forte charge (56 processus de test en parallèle au lieu des 8 par défaut),
  deux tests d'acceptation de la première fonctionnalité (`e2e/acceptance-f1.spec.ts`)
  dépassent leur délai de 30 s. Cela n'a jamais été vu avec le réglage par défaut.
- Dans les tests unitaires, un `afterEach` écrit dans un `describe` s'exécute avant le
  démontage des composants rendus : voir
  [Lint, types et tests unitaires](/fr/testing/#lint-types-et-tests-unitaires).

## Technique

- Le bundle principal pèse environ 1 Mo.
- Les sources du navigateur voient les types Node.js (`tsconfig.json`).
- Au 2026-12-05, après une mise à jour de l'outillage de lint et de build, `pnpm audit` à
  la racine signale 4 avis, tous modérés et tous sur un seul chemin : `vite-plugin-pwa` →
  `workbox-build` → `glob` 11 (et son `minimatch` 10). Ce sont des outils de build,
  absents du site publié ; `pnpm audit --prod` ne signale aucune vulnérabilité connue.
  Les avis sur `cross-spawn` (dont le critique) et sur `terser` sont résorbés.
- Ces 4 avis restent parce que `vite-plugin-pwa` 2.0.0 et `workbox-build` 7.4.1 sont les
  dernières versions publiées et que `workbox-build` demande `glob` 11, alors que les
  correctifs existent seulement à partir de `glob` 14.0.6 et `minimatch` 11. Forcer ces
  versions imposerait un saut de version majeure à un outil qui ne le déclare pas. Ils se
  fermeront par simple mise à jour quand `workbox-build` passera à `glob` 14.
- À la même date, `pnpm audit` dans `documentation/` signale toujours 2 avis modérés
  (`minimatch` 10, demandé par `typedoc` 0.28.20, dernière version publiée), dans
  l'outillage de build seulement, pour la même raison.
- Ces chiffres changent avec le temps : relancez `pnpm audit` et `pnpm audit --prod` pour
  les revérifier.
