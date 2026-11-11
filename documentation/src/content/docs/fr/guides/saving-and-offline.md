---
title: Sauvegarde, hors ligne et confidentialité
description: La sauvegarde automatique dans le navigateur, le travail sans réseau, ce qui reste sur votre machine, l'adresse ?reset et la limite des scènes très lourdes.
---

Voxel Studio n'a ni compte ni serveur. Votre scène vit dans votre navigateur et dans les
fichiers que vous enregistrez.

## Confidentialité

Rien de ce que vous construisez ne quitte votre machine. Il n'y a ni compte, ni serveur,
ni mesure d'audience, ni appel à un service tiers. Les scènes sont sauvegardées dans le
stockage de votre navigateur (IndexedDB et localStorage) et y restent jusqu'à ce que vous
effaciez les données du site.

L'hébergeur qui sert les fichiers du site voit les journaux de requêtes habituels,
adresse IP comprise, comme tout hébergeur web.

## Sauvegarde automatique

La scène en cours est sauvegardée dans le navigateur après chaque modification, dès que
les modifications marquent une pause :

| Scène                 | Sauvegardée après        |
| --------------------- | ------------------------ |
| Jusqu'à 10 000 voxels | 100 ms sans modification |
| Plus de 10 000 voxels | 800 ms sans modification |

Quand vous rechargez la page ou revenez plus tard, l'éditeur s'ouvre sur cette scène,
avec ses voxels, sa palette et ses étapes de construction.

Quand l'onglet est masqué ou fermé, ce qui n'était pas encore écrit est aussi copié dans
un second stockage du navigateur, et le démarrage suivant restaure le plus récent des
deux. Cette copie de secours ne contient que des scènes jusqu'à environ 650 000 voxels.

La sauvegarde automatique n'est pas une sauvegarde de sécurité :

- elle vit dans un seul navigateur, sur une seule machine, et disparaît quand vous
  effacez les données du site ;
- elle contient une seule scène : créer ou ouvrir une autre scène la remplace ;
- avec l'éditeur ouvert dans deux onglets, le dernier onglet qui sauvegarde écrase
  l'autre, sans prévenir.

Enregistrez un fichier projet (« Enregistrer », `Ctrl+S`) pour tout ce que vous voulez
garder : voir [Fichiers](/fr/guides/files/#fichier-projet-voxstudio).

### Quand le navigateur ne peut pas sauvegarder

| Le message commence par                                          | Cause                                                                      | Quoi faire                                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| « La sauvegarde automatique est désactivée »                     | Le navigateur n'offre pas de stockage : navigation privée, stockage bloqué | L'éditeur fonctionne ; enregistrez dans un fichier avant de fermer la page |
| « Enregistrement impossible : l'espace du navigateur est plein » | Le stockage du navigateur est plein                                        | Cliquer sur « Enregistrer dans un fichier » dans le message                |
| « La sauvegarde automatique dans le navigateur a échoué »        | La sauvegarde a échoué pour une autre raison                               | Cliquer sur « Enregistrer dans un fichier » dans le message                |

## Travailler hors ligne

L'éditeur publié fonctionne sans réseau une fois qu'il a été chargé. À la première
visite, le navigateur stocke tous les fichiers du site, et un message le confirme :
« Voxel Studio fonctionne maintenant hors ligne. » Ensuite, la page se recharge sans
connexion et s'ouvre sur votre dernière scène.

Quand une nouvelle version du site a été publiée, le navigateur la télécharge en
arrière-plan au prochain chargement de la page. La version que vous utilisez reste en
place, et un message apparaît : « Nouvelle version disponible. » Cliquez sur
« Recharger » pour basculer ; la scène revient depuis la sauvegarde automatique.

Le fonctionnement hors ligne dépend du navigateur : dans un navigateur sans service
workers, ou quand le stockage du site est bloqué, l'éditeur fonctionne normalement, mais
pas hors ligne. Le serveur de développement (`pnpm dev`) ne fonctionne jamais hors ligne.

## Démarrer sans la scène sauvegardée

Si l'éditeur n'arrive plus à démarrer sur la scène sauvegardée dans le navigateur,
ajoutez `?reset` à la fin de l'adresse :

```text
https://<address of the editor>/?reset
```

L'éditeur démarre sur une scène vide sans lire la scène sauvegardée, et retire `?reset`
de l'adresse. La sauvegarde automatique remplace ensuite la scène sauvegardée par la
nouvelle : la scène précédente est donc perdue, sauf si vous l'avez dans un fichier
projet.

## Scènes trop lourdes à afficher

Un fichier valide peut décrire une scène qui gèlerait l'onglet. Avant d'afficher une
scène venue de l'extérieur de l'éditeur, l'éditeur compte les faces qu'il aurait à
dessiner, et refuse la scène au-delà de **2,4 millions de faces visibles**.

Le contrôle s'applique à un fichier `.voxstudio` que vous ouvrez, à un fichier `.vox` que
vous importez, et à la scène restaurée depuis le navigateur au démarrage.

- Une face plaquée contre un voxel de la même étape de construction, ou d'une étape
  antérieure, n'est pas dessinée : un modèle plein montre donc peu de faces. Une grille
  de 256 × 256 × 256 entièrement remplie en montre 393 216.
- Toute scène jusqu'à 400 000 voxels s'ouvre, quelle que soit sa forme.
- Les scènes plus grandes s'ouvrent tant que la plupart de leurs voxels sont enfouis. Ce
  sont les voxels dispersés et isolés qui alourdissent une scène.

| Où                                   | Ce qui se passe                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| « Ouvrir »                           | Le fichier est refusé avec un message ; la scène en cours et sa sauvegarde automatique ne sont pas touchées               |
| « Importer .vox »                    | Le fichier est refusé avec un message ; la scène en cours et sa sauvegarde automatique ne sont pas touchées               |
| Scène sauvegardée dans le navigateur | Elle n'est ni ouverte ni effacée ; une scène vide s'ouvre, et la sauvegarde est remplacée quand vous modifiez cette scène |

La limite elle-même est
[`MAX_OPENABLE_FACE_COUNT`](/fr/reference/api/features/storage/variables/max_openable_face_count/).
