---
title: Saving, offline use and privacy
description: The automatic save in the browser, working without a network, what stays on your machine, the ?reset address and the limit on very heavy scenes.
---

Voxel Studio has no account and no server. Your scene lives in your browser and in the
files you save.

## Privacy

Nothing you build leaves your machine. There is no account, no server, no analytics and no
call to a third-party service. Scenes are saved in the storage of your browser (IndexedDB
and localStorage) and stay there until you clear the data of the site.

The host that serves the files of the site sees the usual request logs, IP address
included, like any web host.

## Automatic save

The scene you are editing is saved in the browser after each change, once the changes
pause:

| Scene                   | Saved after             |
| ----------------------- | ----------------------- |
| Up to 10,000 voxels     | 100 ms without a change |
| More than 10,000 voxels | 800 ms without a change |

When you reload the page or come back later, the editor opens on that scene, with its
voxels, its palette and its build steps.

When the tab is hidden or closed, what was not written yet is also copied to a second
storage of the browser, and the next start restores the newer of the two. This safety
copy only holds scenes up to about 650,000 voxels.

The automatic save is not a backup:

- it lives in one browser, on one machine, and disappears when you clear the data of the
  site;
- it holds one scene: creating or opening another scene replaces it;
- with the editor open in two tabs, the last tab that saves overwrites the other, without
  warning.

Save a project file ("Enregistrer", `Ctrl+S`) for anything you want to keep: see
[Files](/en/guides/files/#project-file-voxstudio).

### When the browser cannot save

| Message starts with                                            | Cause                                                            | What to do                                               |
| -------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
| "La sauvegarde automatique est désactivée"                     | The browser offers no storage: private browsing, storage blocked | The editor works; save in a file before closing the page |
| "Enregistrement impossible : l'espace du navigateur est plein" | The storage of the browser is full                               | Click "Enregistrer dans un fichier" in the message       |
| "La sauvegarde automatique dans le navigateur a échoué"        | The save failed for another reason                               | Click "Enregistrer dans un fichier" in the message       |

## Working offline

The published editor works without a network once it has been loaded. On the first
visit, the browser stores every file of the site, and a message confirms it: "Voxel
Studio fonctionne maintenant hors ligne." From then on, the page reloads without a
connection and opens on your last scene.

When a new version of the site has been published, the browser downloads it in the
background the next time you load the page. The version you are using stays in place,
and a message appears: "Nouvelle version disponible." Click "Recharger" to switch; the
scene comes back from the automatic save.

Offline use depends on the browser: in a browser without service workers, or when site
storage is blocked, the editor works as usual, only not offline. The development server
(`pnpm dev`) never works offline.

## Start without the saved scene

If the editor ever fails to start on the scene saved in the browser, add `?reset` at the
end of the address:

```text
https://<address of the editor>/?reset
```

The editor starts on an empty scene without reading the saved one, and removes `?reset`
from the address. The automatic save then replaces the saved scene with the new one, so
the previous scene is lost unless you have it in a project file.

## Scenes too heavy to display

A valid file can describe a scene that would freeze the tab. Before a scene from outside
the editor is displayed, the editor counts the faces it would have to draw, and refuses
the scene above **2.4 million visible faces**.

The check applies to a `.voxstudio` file you open, a `.vox` file you import, and the
scene restored from the browser at start.

- A face pressed against a voxel of the same build step, or of an earlier one, is not
  drawn, so a solid model shows few faces: a completely filled 256 × 256 × 256 grid
  shows 393,216.
- Any scene of up to 400,000 voxels opens, whatever its shape.
- Larger scenes open as long as most of their voxels are buried. Scattered, isolated
  voxels are what makes a scene heavy.

| Where                      | What happens                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| "Ouvrir"                   | The file is refused with a message; the current scene and its automatic save are untouched               |
| "Importer .vox"            | The file is refused with a message; the current scene and its automatic save are untouched               |
| Scene saved in the browser | It is not opened and not erased; an empty scene opens, and the save is replaced when you edit that scene |

The limit itself is
[`MAX_OPENABLE_FACE_COUNT`](/en/reference/api/features/storage/variables/max_openable_face_count/).
