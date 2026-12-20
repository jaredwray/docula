import fs from "node:fs";
import { isConfinedDirectory, isConfinedRegularFile } from "./builder-utils.js";
import type { DoculaSiteFiles } from "./site-files.js";

/**
 * Read the Markdown files of the site into a file map. The map has the
 * documents in `docs` and in each section folder, and the changelog entries.
 * The loader skips each symbolic link and each path that leaves its folder.
 */
export function loadSiteFiles(sitePath: string): DoculaSiteFiles {
	const files: DoculaSiteFiles = new Map();

	const docsPath = `${sitePath}/docs`;
	if (isConfinedDirectory(docsPath, sitePath)) {
		loadMarkdownFiles(files, sitePath, "docs", docsPath);
		for (const name of fs.readdirSync(docsPath)) {
			if (isConfinedDirectory(`${docsPath}/${name}`, docsPath)) {
				loadMarkdownFiles(files, sitePath, `docs/${name}`, docsPath);
			}
		}
	}

	const changelogPath = `${sitePath}/changelog`;
	if (isConfinedDirectory(changelogPath, sitePath)) {
		loadMarkdownFiles(files, sitePath, "changelog", changelogPath);
	}

	return files;
}

function loadMarkdownFiles(
	files: DoculaSiteFiles,
	sitePath: string,
	directory: string,
	basePath: string,
): void {
	const directoryPath = `${sitePath}/${directory}`;
	for (const name of fs.readdirSync(directoryPath)) {
		const filePath = `${directoryPath}/${name}`;
		if (
			(name.endsWith(".md") || name.endsWith(".mdx")) &&
			isConfinedRegularFile(filePath, basePath)
		) {
			files.set(`${directory}/${name}`, {
				content: fs.readFileSync(filePath, "utf8"),
				lastModified: fs.statSync(filePath).mtime.toISOString(),
			});
		}
	}
}
