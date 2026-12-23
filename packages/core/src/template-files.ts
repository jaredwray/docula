import type { DoculaTemplates } from "./types.js";

/**
 * The text files of a template. Each key is a path relative to the template
 * folder, with "/" as the separator. For example, "includes/header.hbs".
 */
export type DoculaTemplateFiles = Map<string, string>;

/**
 * The folders of a template that have partials. If two folders have a partial
 * with the same name, the last folder has priority.
 */
export const partialFolders = ["partials", "includes", "templates"];

/**
 * Find the page template with the given name. The function ignores the
 * extension and the letter case.
 */
export function findTemplateFile(
	files: DoculaTemplateFiles,
	name: string,
): string | undefined {
	return [...files.keys()].find(
		(file) => file.split(".")[0].toLowerCase() === name.toLowerCase(),
	);
}

/**
 * Select the page templates that the site uses.
 */
export function selectTemplates(
	files: DoculaTemplateFiles,
	hasDocuments: boolean,
	hasChangelog: boolean,
): DoculaTemplates {
	const documents = hasDocuments ? findTemplateFile(files, "docs") : undefined;
	const api = findTemplateFile(files, "api");
	const changelog = hasChangelog
		? findTemplateFile(files, "changelog")
		: undefined;
	const changelogEntry = hasChangelog
		? findTemplateFile(files, "changelog-entry")
		: undefined;
	return {
		home: findTemplateFile(files, "home") ?? "home",
		...(documents && { docPage: documents }),
		...(api && { api }),
		...(changelog && { changelog }),
		...(changelogEntry && { changelogEntry }),
	};
}
