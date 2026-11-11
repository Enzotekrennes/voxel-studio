/**
 * Checks that the English and French pages of the site match: the same pages on both
 * sides, and for each pair the same headings (levels, in the same order) and the same
 * code blocks, which are never translated. A French page can then be compared with the
 * English one line by line.
 *
 * Run it from the `documentation/` folder; the exit code is 1 when a difference is found:
 *
 *   pnpm check:translations
 *
 * The generated reference (`en/reference/`) exists in English only and is left out. The
 * wording of a translation is not checked: only its structure.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Folder of the pages, one sub-folder per language. */
const DOCS_DIRECTORY = fileURLToPath(new URL('../src/content/docs', import.meta.url));

/** Language the pages are written in first, and the one they are translated to. */
const SOURCE_LANGUAGE = 'en';
const TARGET_LANGUAGE = 'fr';

/** Folder of the generated reference, in the source language only. */
const REFERENCE_FOLDER = 'reference';

/**
 * Lists the pages of a language.
 *
 * @param {string} language - Language folder, for instance `en`.
 * @returns {string[]} Paths relative to that folder, with "/" separators, sorted;
 *   Markdown and MDX files only, without the generated reference.
 */
function listPages(language) {
  return readdirSync(path.join(DOCS_DIRECTORY, language), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && /\.mdx?$/.test(entry.name))
    .map((entry) =>
      path
        .relative(
          path.join(DOCS_DIRECTORY, language),
          path.join(entry.parentPath, entry.name),
        )
        .split(path.sep)
        .join('/'),
    )
    .filter((page) => !page.startsWith(`${REFERENCE_FOLDER}/`))
    .sort();
}

/**
 * Reads the structure of a page.
 *
 * @param {string} language - Language folder.
 * @param {string} page - Path of the page relative to that folder.
 * @returns {{ headings: string, codeBlocks: string[] }} `headings`: the level of each
 *   heading, in order, as one string ("2 2 3 2"). `codeBlocks`: the content of each
 *   fenced code block, fences included, in order.
 */
function readStructure(language, page) {
  const text = readFileSync(path.join(DOCS_DIRECTORY, language, page), 'utf8').replace(
    /\r\n/g,
    '\n',
  );
  const codeBlocks = Array.from(
    text.matchAll(/^```[^\n]*\n[\s\S]*?^```$/gm),
    ([block]) => block,
  );
  const prose = codeBlocks.reduce((rest, block) => rest.replace(block, ''), text);
  const headings = Array.from(
    prose.matchAll(/^(#{1,6}) /gm),
    ([, marks]) => marks.length,
  );
  return { headings: headings.join(' '), codeBlocks };
}

const sourcePages = listPages(SOURCE_LANGUAGE);
const targetPages = listPages(TARGET_LANGUAGE);
const problems = [
  ...sourcePages
    .filter((page) => !targetPages.includes(page))
    .map(
      (page) =>
        `${TARGET_LANGUAGE}/${page} is missing (${SOURCE_LANGUAGE}/${page} exists).`,
    ),
  ...targetPages
    .filter((page) => !sourcePages.includes(page))
    .map((page) => `${TARGET_LANGUAGE}/${page} has no ${SOURCE_LANGUAGE} page.`),
];

for (const page of sourcePages.filter((candidate) => targetPages.includes(candidate))) {
  const source = readStructure(SOURCE_LANGUAGE, page);
  const target = readStructure(TARGET_LANGUAGE, page);
  if (source.headings !== target.headings) {
    problems.push(
      `${page}: headings differ. ${SOURCE_LANGUAGE}: ${source.headings} / ${TARGET_LANGUAGE}: ${target.headings}`,
    );
  }
  if (source.codeBlocks.length !== target.codeBlocks.length) {
    problems.push(
      `${page}: ${String(source.codeBlocks.length)} code blocks in ${SOURCE_LANGUAGE}, ${String(target.codeBlocks.length)} in ${TARGET_LANGUAGE}.`,
    );
    continue;
  }
  source.codeBlocks.forEach((block, index) => {
    if (block !== target.codeBlocks[index]) {
      problems.push(
        `${page}: code block ${String(index + 1)} differs between ${SOURCE_LANGUAGE} and ${TARGET_LANGUAGE}; code is not translated.`,
      );
    }
  });
}

if (problems.length > 0) {
  console.error(`Translations do not match (${String(problems.length)} problems):`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(
  `Translations match: ${String(sourcePages.length)} pages in ${SOURCE_LANGUAGE} and ${TARGET_LANGUAGE}, same headings and code blocks.`,
);
