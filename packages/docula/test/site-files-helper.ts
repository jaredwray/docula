import type { DoculaSiteFiles } from "../src/site-files.js";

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
