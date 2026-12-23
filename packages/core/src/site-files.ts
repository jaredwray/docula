/**
 * One text file of the site. `lastModified` is an ISO 8601 date and time.
 */
export type DoculaSiteFile = {
	content: string;
	lastModified: string;
};

/**
 * The text files of the site. Each key is a path relative to the site
 * folder, with "/" as the separator. For example, "docs/guide/index.md".
 */
export type DoculaSiteFiles = Map<string, DoculaSiteFile>;

/**
 * Return the Markdown files that are direct children of a directory. Each item
 * has the path and the file. The items keep the sequence of the file map.
 */
export function listMarkdownFiles(
	files: DoculaSiteFiles,
	directory: string,
): Array<[string, DoculaSiteFile]> {
	const prefix = `${directory}/`;
	return [...files].filter(
		([filePath]) =>
			filePath.startsWith(prefix) &&
			/\.mdx?$/.test(filePath) &&
			!filePath.slice(prefix.length).includes("/"),
	);
}
