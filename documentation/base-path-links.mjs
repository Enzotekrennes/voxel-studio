/**
 * Makes the links between pages follow the base path of the site. Pages are written with
 * links from the root of the site ("/en/getting-started/"); when the site is served under
 * a base path ("/voxel-studio/docs/"), each of these links gets the base path in front
 * of it while the page is compiled. Exposes `basePathLinks`, an Astro integration.
 *
 * It runs on the Markdown tree, before the link validation plugin reads the compiled
 * page: a link that points nowhere is still reported, whatever the base path. Links
 * written by the generated reference already carry the base path and are left alone, as
 * are external addresses, anchors of the same page and relative links.
 */

/**
 * Tells whether a link is written from the root of the site and lacks the base path.
 *
 * @param {string} url - Target of the link, as written in the page.
 * @param {string} base - Base path of the site, starting and ending with "/".
 * @returns {boolean} `true` for "/en/x/" under the base "/docs/"; `false` for
 *   "/docs/en/x/", "//host/x", "https://host/x", "#anchor" and "../x/".
 */
function lacksBasePath(url, base) {
  return url.startsWith('/') && !url.startsWith('//') && !url.startsWith(base);
}

/**
 * Builds the Markdown plugin that rewrites the links of one page.
 *
 * @param {string} base - Base path of the site, starting and ending with "/".
 * @returns {object} A plugin of the Markdown processor of Astro (mdast phase).
 */
function createLinkPlugin(base) {
  const prefix = base.slice(0, -1);
  return {
    name: 'base-path-links',
    link(node, context) {
      if (lacksBasePath(node.url, base)) {
        context.setField(node, 'url', `${prefix}${node.url}`);
      }
    },
  };
}

/**
 * Astro integration that prefixes the root-relative links of every Markdown page with
 * the base path of the site.
 *
 * @returns {import('astro').AstroIntegration} The integration, to list in
 *   `integrations`; its position in the list does not matter.
 * @throws {Error} At configuration time, when the Markdown processor of the project is
 *   not the default one of Astro: the plugin is written for its plugin interface.
 * @remarks Adds one plugin to the Markdown processor of the project. Does nothing when
 *   the base path is "/".
 */
export function basePathLinks() {
  return {
    name: 'base-path-links',
    hooks: {
      'astro:config:setup'({ config }) {
        if (config.base === '/') return;
        const { processor } = config.markdown;
        if (
          processor.name !== 'satteri' ||
          !Array.isArray(processor.options.mdastPlugins)
        ) {
          throw new Error(
            `Cannot prefix links with the base path: the Markdown processor "${processor.name}" is not supported by documentation/base-path-links.mjs. Use the default processor of Astro, or adapt the plugin.`,
          );
        }
        const base = config.base.endsWith('/') ? config.base : `${config.base}/`;
        processor.options.mdastPlugins.push(createLinkPlugin(base));
      },
    },
  };
}
