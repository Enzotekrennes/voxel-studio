/**
 * Content collections of the site: the pages (`src/content/docs/`), checked against the
 * frontmatter schema of Starlight, and the interface strings (`src/content/i18n/`, one
 * file per language): those that replace strings of Starlight, and those of the
 * components of this site, declared here.
 */
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

/**
 * Interface strings of the components in `src/components/`. Written in `en.json` first;
 * a language that lacks one shows the English text.
 */
const componentStrings = z
  .object({
    /** Button of `AnimatedImage` while the image is still. */
    'animatedImage.play': z.string(),
    /** Button of `AnimatedImage` while the animation plays. */
    'animatedImage.pause': z.string(),
  })
  .partial();

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  i18n: defineCollection({
    loader: i18nLoader(),
    schema: i18nSchema({ extend: componentStrings }),
  }),
};
