import fs from "node:fs";
import path from "node:path";
import type {
	DoculaOpenApiSpecFile,
	DoculaSiteFile,
	DoculaSiteFiles,
} from "@docula/core";
import { isRemoteUrl } from "@docula/core";
import {
	isConfinedDirectory,
	isConfinedRegularFile,
	isPathWithinBasePath,
	isSymbolicLink,
	toPosixPath,
} from "./path-checks.js";

/**
 * The text files that the build reads from the root of the site folder.
 */
const rootFileNames = [
	"README.md",
	"announcement.md",
	"llms.txt",
	"llms-full.txt",
	"robots.txt",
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

/**
 * Find each symbolic link that hides content of the site. The build does not
 * follow a link, so the site has no page or asset for it. The function ignores
 * a name that starts with a dot, because an editor can make such a link. Each
 * path is relative to the site folder.
 */
export function findContentLinks(sitePath: string): string[] {
	const paths = [
		...rootFileNames,
		"favicon.ico",
		"logo.svg",
		"logo.png",
		"logo_horizontal.png",
		"variables.css",
		"docs",
		"changelog",
		"public",
		...findSwaggerFiles(sitePath),
	];
	return [
		...paths.filter((name) => isSymbolicLink(`${sitePath}/${name}`)),
		...findLinksInFolder(sitePath, "docs"),
		...findLinksInFolder(sitePath, "changelog"),
	];
}

function findLinksInFolder(sitePath: string, folder: string): string[] {
	if (!isConfinedDirectory(`${sitePath}/${folder}`, sitePath)) {
		return [];
	}

	return fs
		.readdirSync(`${sitePath}/${folder}`)
		.filter((name) => !name.startsWith("."))
		.flatMap((name) => {
			const file = `${folder}/${name}`;
			return isSymbolicLink(`${sitePath}/${file}`)
				? [file]
				: findLinksInFolder(sitePath, file);
		});
}

/**
 * Find the file that gives the favicon of the site. A `favicon.ico` file has
 * priority. Without it, the site uses its logo as the favicon.
 */
export function findFaviconFile(sitePath: string): string | undefined {
	return ["favicon.ico", "logo.svg", "logo.png"].find((name) =>
		isConfinedRegularFile(`${sitePath}/${name}`, sitePath),
	);
}

/**
 * Find `api/swagger.json` and the `swagger.json` file in each folder of
 * `api`. Each path is relative to the site folder. The function also finds a
 * symbolic link, so the caller must do its own check before it reads a file.
 */
export function findSwaggerFiles(sitePath: string): string[] {
	const files = ["api/swagger.json"];
	try {
		for (const entry of fs.readdirSync(`${sitePath}/api`, {
			withFileTypes: true,
		})) {
			if (entry.isDirectory()) {
				files.push(`api/${entry.name}/swagger.json`);
			}
		}
	} catch {
		// The site has no api folder.
	}

	return files.filter((file) => fs.existsSync(`${sitePath}/${file}`));
}

/**
 * Read the local spec file that a spec URL names. The function returns
 * `undefined` for a remote URL, for a symbolic link, and for a path that
 * leaves the site folder.
 */
export function loadOpenApiSpecFile(
	sitePath: string,
	specUrl: string,
): DoculaOpenApiSpecFile | undefined {
	if (isRemoteUrl(specUrl)) {
		return undefined;
	}

	const urlPath = specUrl.split(/[?#]/)[0].replace(/^\//, "");
	const resolvedSitePath = path.resolve(sitePath);
	const filePath = path.resolve(path.join(sitePath, urlPath));
	if (
		!isPathWithinBasePath(filePath, resolvedSitePath) ||
		!isConfinedRegularFile(filePath, resolvedSitePath)
	) {
		return undefined;
	}

	return {
		path: toPosixPath(path.relative(resolvedSitePath, filePath)),
		content: fs.readFileSync(filePath, "utf8"),
	};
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
