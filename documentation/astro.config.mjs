// @ts-check
/**
 * Configuration of the documentation site: a Starlight site in English and French, with
 * the TypeScript reference generated from the comments of the editor (`../src`) at each
 * build and the links between pages checked at the end of the build.
 * Deployment settings (base path, address of the site, address of the repository) come
 * from environment variables: see `site-config.mjs` and `.env.example`.
 * The Python reference is not generated here: see `scripts/generate-python-reference.mjs`.
 */
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import starlightTypeDoc from 'starlight-typedoc';

import { basePathLinks } from './base-path-links.mjs';
import { readSiteConfig } from './site-config.mjs';

const { basePath, siteUrl, repositoryUrl } = readSiteConfig();

/**
 * Public entry points of the editor, one per feature: what other features may import.
 * Two modules of the build configuration follow; `vite.config.ts` imports them directly.
 */
const API_ENTRY_POINTS = [
  '../src/features/scene/index.ts',
  '../src/features/editing/index.ts',
  '../src/features/steps/index.ts',
  '../src/features/storage/index.ts',
  '../src/features/formats/vox/index.ts',
  '../src/features/formats/greedy/index.ts',
  '../src/features/formats/glb/index.ts',
  '../src/features/viewport/index.ts',
  '../src/features/viewport/maquette/index.ts',
  '../src/features/offline/index.ts',
  '../src/features/shell/index.ts',
  '../src/components/ui/index.ts',
  '../src/features/offline/base-path.ts',
  '../src/lib/content-security-policy.ts',
];

/** Folder of the generated TypeScript reference, under `src/content/docs/`. */
const API_OUTPUT_DIRECTORY = 'en/reference/api';

/**
 * Where the reference says each symbol is defined. With the address of the repository,
 * a link to the file on its main branch; without it, nothing, rather than a link to an
 * address nobody confirmed. TypeDoc gives the path of a file relative to the folder the
 * entry points share, `src/`, hence the `src/` written in the address.
 */
const API_SOURCE_OPTIONS =
  repositoryUrl === undefined
    ? { disableSources: true }
    : {
        disableGit: true,
        gitRevision: 'main',
        sourceLinkTemplate: `${repositoryUrl}/blob/{gitRevision}/src/{path}#L{line}`,
      };

export default defineConfig({
  base: basePath,
  site: siteUrl,
  // Both languages live under their own prefix: the bare address opens the English home.
  redirects: { '/': `${basePath}en/` },
  // The images of the home page (the animated replay, its still frame and the Blender
  // render) are those of the repository, one folder up, in `.github/assets/`.
  vite: { server: { fs: { allow: ['..'] } } },
  integrations: [
    basePathLinks(),
    starlight({
      title: { en: 'Voxel Studio docs', fr: 'Documentation Voxel Studio' },
      defaultLocale: 'en',
      locales: {
        en: { label: 'English', lang: 'en' },
        fr: { label: 'Français', lang: 'fr' },
      },
      favicon: '/favicon.svg',
      // The page for unknown addresses is `src/content/docs/404.md`, in both languages.
      disable404Route: true,
      social:
        repositoryUrl === undefined
          ? []
          : [{ icon: 'github', label: 'GitHub', href: repositoryUrl }],
      plugins: [
        starlightTypeDoc({
          entryPoints: API_ENTRY_POINTS,
          tsconfig: '../tsconfig.json',
          output: API_OUTPUT_DIRECTORY,
          typeDoc: {
            name: 'TypeScript API',
            // One "index" page per module: the plugin deletes module pages named README.
            entryFileName: 'index',
            ...API_SOURCE_OPTIONS,
          },
        }),
        starlightLinksValidator({
          // The reference exists in English only: a French page may link to its
          // French address, which shows the English text with a notice.
          errorOnFallbackPages: false,
        }),
      ],
      sidebar: [
        {
          label: 'Start here',
          translations: { fr: 'Pour commencer' },
          items: ['getting-started'],
        },
        {
          label: 'Using the editor',
          translations: { fr: "Utiliser l'éditeur" },
          items: [
            'guides/editor',
            'guides/build-steps',
            'guides/files',
            'guides/maquette-preview',
            'guides/saving-and-offline',
            'guides/blender',
            'guides/keyboard-shortcuts',
          ],
        },
        {
          label: 'Publishing and upkeep',
          translations: { fr: 'Publier et entretenir' },
          items: ['deployment', 'operations', 'known-limits'],
        },
        {
          label: 'Contributing',
          translations: { fr: 'Contribuer' },
          items: ['architecture', 'testing'],
        },
        {
          label: 'Reference',
          translations: { fr: 'Référence' },
          items: [
            {
              label: 'TypeScript API',
              translations: { fr: 'API TypeScript' },
              collapsed: true,
              items: [{ autogenerate: { directory: 'reference/api', collapsed: true } }],
            },
            {
              label: 'Blender script',
              translations: { fr: 'Script Blender' },
              slug: 'reference/blender/voxel-studio-import',
            },
          ],
        },
      ],
    }),
  ],
});
