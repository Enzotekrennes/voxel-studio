/**
 * Content collections of the site: the pages (`src/content/docs/`), checked against the
 * frontmatter schema of Starlight, and the interface strings that replace those of
 * Starlight (`src/content/i18n/`, one file per language).
 */
import { defineCollection } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
