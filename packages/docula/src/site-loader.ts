import fs from "node:fs";
import { isConfinedDirectory, isConfinedRegularFile } from "./builder-utils.js";
import type { DoculaSiteFile, DoculaSiteFiles } from "./site-files.js";

/**
 * The text files that the build reads from the root of the site folder.
 */
const rootFileNames = [
	"README.md",
	"announcement.md",
	"llms.txt",
	"llms-full.txt",
];

/**
 * Read the text files of the site into a file map. The map has the root
 * files, the documents in `docs` and in each section folder, and the
 * changelog entries. The loader skips each symbolic link and each path that
 * leaves its folder.
 */
export function loadSiteFiles(sitePath: string): DoculaSiteFiles {
	const files: DoculaSiteFiles = new Map();

	for (const name of rootFileNames) {
		const filePath = `${sitePath}/${name}`;
		if (isConfinedRegularFile(filePath, sitePath)) {
			files.set(name, readSiteFile(filePath));
		}
	}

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
			files.set(`${directory}/${name}`, readSiteFile(filePath));
		}
	}
}

function readSiteFile(filePath: string): DoculaSiteFile {
	return {
		content: fs.readFileSync(filePath, "utf8"),
		lastModified: fs.statSync(filePath).mtime.toISOString(),
	};
}
