import fs from "node:fs";
import { getChangelogEntries } from "../src/builder-changelog.js";
import { getDocuments } from "../src/builder-documents.js";
import type { DoculaSiteFiles } from "../src/site-files.js";
import {
	createTemplateRenderer,
	type DoculaRenderTemplate,
} from "../src/template-engine.js";
import type { DoculaTemplateFiles } from "../src/template-files.js";
import type {
	DoculaChangelogEntry,
	DoculaData,
	DoculaDocument,
	DoculaLogger,
	DoculaOutputFile,
	DoculaSiteOptions,
} from "../src/types.js";

/**
 * A logger that shows no messages.
 */
export const silentLogger: DoculaLogger = {
	step() {},
	fileBuilt() {},
	error() {},
};

/**
 * Read the text of each file in a fixture folder. Each key is a path relative
 * to the folder, with "/" as the separator.
 */
function readTexts(folder: string, extension: RegExp): Record<string, string> {
	const texts: Record<string, string> = {};
	for (const entry of fs.readdirSync(folder, { recursive: true })) {
		const filePath = String(entry).replaceAll("\\", "/");
		if (extension.test(filePath)) {
			texts[filePath] = fs.readFileSync(`${folder}/${filePath}`, "utf8");
		}
	}

	return texts;
}

/**
 * Read the Markdown files of a fixture site into a file map.
 */
export function loadSiteFiles(sitePath: string): DoculaSiteFiles {
	return makeSiteFiles(readTexts(sitePath, /\.mdx?$/));
}

/**
 * Read the page templates and the partials of a template folder.
 */
export function loadTemplateFiles(templatePath: string): DoculaTemplateFiles {
	return new Map(Object.entries(readTexts(templatePath, /\.hbs$/)));
}

/**
 * Make the file map of a site from the text of each file.
 */
export function makeSiteFiles(texts: Record<string, string>): DoculaSiteFiles {
	return new Map(
		Object.entries(texts).map(([filePath, content]) => [
			filePath,
			{ content, lastModified: "2026-01-01T00:00:00.000Z" },
		]),
	);
}

/**
 * Give the function that renders the pages with the templates of a folder.
 *
 * @param templatePath - Path to the template folder.
 */
export function templateRenderer(templatePath: string): DoculaRenderTemplate {
	return createTemplateRenderer(loadTemplateFiles(templatePath));
}

/**
 * Give the text of one rendered file. The function throws an error if the list
 * has no text file with this path.
 *
 * @param files - The rendered files.
 * @param filePath - Path of the file, relative to the output directory.
 */
export function getFileText(
	files: DoculaOutputFile[],
	filePath: string,
): string {
	const file = files.find((item) => item.path === filePath);
	if (!file || !("content" in file)) {
		throw new Error(`No rendered text file at ${filePath}`);
	}

	return file.content;
}

/**
 * Load a site from the disk and return one of its documents. The document
 * comes from the document list of the site, as in a build.
 *
 * @param options - The options of the site.
 * @param sitePath - Path to the site folder.
 * @param filePath - Path of the source file, relative to the site folder.
 * @returns The document.
 */
export function getSiteDocument(
	options: DoculaSiteOptions,
	sitePath: string,
	filePath: string,
): DoculaDocument {
	const documents = getDocuments(
		loadSiteFiles(sitePath),
		{} as DoculaData,
		options,
	);
	const document = documents.find((item) => item.documentPath === filePath);
	if (!document) {
		throw new Error(`The site has no document at ${filePath}`);
	}

	return document;
}

/**
 * Load a site from the disk and return one of its changelog entries. The
 * entry comes from the changelog list of the site, as in a build.
 *
 * @param options - The options of the site.
 * @param sitePath - Path to the site folder.
 * @param slug - The slug of the entry.
 * @returns The changelog entry.
 */
export function getSiteChangelogEntry(
	options: DoculaSiteOptions,
	sitePath: string,
	slug: string,
): DoculaChangelogEntry {
	const entries = getChangelogEntries(loadSiteFiles(sitePath), options);
	const entry = entries.find((item) => item.slug === slug);
	if (!entry) {
		throw new Error(`The site has no changelog entry with the slug ${slug}`);
	}

	return entry;
}
