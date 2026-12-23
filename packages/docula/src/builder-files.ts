import fs from "node:fs";
import path from "node:path";
import type { DoculaData } from "@docula/core";
import { toOutputPath } from "@docula/core";
import type { Hashery } from "hashery";
import {
	ensureCacheInGitignore,
	hashFile,
	listFilesRecursive,
} from "./builder-cache.js";
import type { DoculaOutputCopy, DoculaOutputTarget } from "./builder-output.js";
import type { DoculaConsole } from "./console.js";
import type { DoculaOptions } from "./options.js";
import {
	isConfinedDirectory,
	isConfinedRegularFile,
	isPathWithinBasePath,
	isSafeCacheDirectory,
	toPosixPath,
} from "./path-checks.js";
import { findSwaggerFiles } from "./site-loader.js";

function copyDirectory(source: string, target: string): void {
	const files = fs.readdirSync(source);

	for (const file of files) {
		/* v8 ignore next -- @preserve */
		if (file.startsWith(".")) {
			continue;
		}

		const sourcePath = `${source}/${file}`;
		const targetPath = `${target}/${file}`;

		const stat = fs.lstatSync(sourcePath);

		// Skip symbolic links to prevent copying sensitive files
		/* v8 ignore next 3 -- @preserve */
		if (stat.isSymbolicLink()) {
			continue;
		}

		if (stat.isDirectory()) {
			fs.mkdirSync(targetPath, { recursive: true });
			copyDirectory(sourcePath, targetPath);
		} else {
			fs.mkdirSync(target, { recursive: true });
			fs.copyFileSync(sourcePath, targetPath);
		}
	}
}

/**
 * The assets that a build copies, with the console lines that report them.
 */
export type DoculaAssetGroup = {
	files: DoculaOutputCopy[];
	/** The step line that the console shows before the group. */
	step?: string;
	/** True when the console shows a line for each file that the build copied. */
	reportFiles?: boolean;
	/** The folder name that the console shows in one line for the group. */
	reportFolder?: string;
};

/**
 * List each asset that the build copies to the output directory. The function
 * reads the site folder and the template folder. It puts the hash of each
 * asset in `currentAssets`.
 */
export function listAssets(
	hash: Hashery,
	options: DoculaOptions,
	target: DoculaOutputTarget,
	data: DoculaData,
	currentAssets: Record<string, string>,
): DoculaAssetGroup[] {
	const { sitePath, templatePath, output } = target;

	const hashAsset = (key: string, filePath: string) => {
		currentAssets[key] = hashFile(hash, filePath);
	};

	const listNamedAsset = (name: string, outputPath: string) => {
		const filePath = `${sitePath}/${name}`;
		if (!isConfinedRegularFile(filePath, sitePath)) {
			return [];
		}

		hashAsset(name, filePath);
		return [{ path: outputPath, source: name }];
	};

	const listTemplateFolder = (folder: string): DoculaAssetGroup[] => {
		/* v8 ignore next 3 -- @preserve */
		if (!fs.existsSync(`${templatePath}/${folder}`)) {
			return [];
		}

		return [
			{
				files: listTemplateFiles(templatePath, folder).map((file) => ({
					path: file,
					source: file,
					root: "template",
				})),
				reportFolder: `${folder}/`,
			},
		];
	};

	const groups: DoculaAssetGroup[] = [
		{
			files: [
				"favicon.ico",
				"logo.svg",
				"logo.png",
				"logo_horizontal.png",
			].flatMap((name) => listNamedAsset(name, name)),
			reportFiles: true,
		},
		...listTemplateFolder("css"),
		...listTemplateFolder("js"),
		{
			files: listNamedAsset("variables.css", "css/variables.css"),
			reportFiles: true,
		},
	];

	// The API page copies the spec files, so this code only records the hashes
	for (const file of findSwaggerFiles(sitePath)) {
		if (isConfinedRegularFile(`${sitePath}/${file}`, sitePath)) {
			hashAsset(file, `${sitePath}/${file}`);
		}
	}

	if (isConfinedDirectory(`${sitePath}/public`, sitePath)) {
		groups.push({
			step: "Copying public folder...",
			files: listPublicFiles(sitePath, "public", output).map((file) => {
				hashAsset(file, `${sitePath}/${file}`);
				return { path: file.slice("public/".length), source: file };
			}),
			reportFiles: true,
		});
	}

	groups.push({
		files: [
			...listChangelogAssets(options, target, data),
			...listDocumentAssets(options, target, data),
		],
	});

	return groups;
}

/**
 * List the files in a template folder. Each path is relative to the template
 * folder.
 */
function listTemplateFiles(templatePath: string, folder: string): string[] {
	const results: string[] = [];
	for (const name of fs.readdirSync(`${templatePath}/${folder}`)) {
		/* v8 ignore next -- @preserve */
		if (name.startsWith(".")) {
			continue;
		}

		const file = `${folder}/${name}`;
		const stat = fs.lstatSync(`${templatePath}/${file}`);
		if (stat.isDirectory()) {
			results.push(...listTemplateFiles(templatePath, file));
		} else if (stat.isFile()) {
			results.push(file);
		}
	}

	return results;
}

/**
 * List the files in the public folder. Each path is relative to the site
 * folder. The list does not have the output directory, because a build must
 * not copy its own output.
 */
function listPublicFiles(
	sitePath: string,
	folder: string,
	output: string,
): string[] {
	const results: string[] = [];
	for (const name of fs.readdirSync(`${sitePath}/${folder}`)) {
		const file = `${folder}/${name}`;
		if (isPathWithinBasePath(`${sitePath}/${file}`, output)) {
			continue;
		}

		const stat = fs.lstatSync(`${sitePath}/${file}`);
		if (stat.isDirectory()) {
			results.push(...listPublicFiles(sitePath, file, output));
		} else if (stat.isFile()) {
			results.push(file);
		}
	}

	return results;
}

function listChangelogAssets(
	options: DoculaOptions,
	target: DoculaOutputTarget,
	data: DoculaData,
): DoculaOutputCopy[] {
	const { sitePath, output } = target;
	const changelogPath = `${sitePath}/changelog`;
	if (!isConfinedDirectory(changelogPath, sitePath)) {
		return [];
	}

	return listContentAssets(options, changelogPath, output).map((asset) => ({
		path: toOutputPath(data.changelogPath, toPosixPath(asset)),
		source: `changelog/${toPosixPath(asset)}`,
	}));
}

/**
 * List the assets that each document names. The build copies an asset next to
 * the page of the document, so a relative path in the Markdown stays correct.
 */
function listDocumentAssets(
	options: DoculaOptions,
	target: DoculaOutputTarget,
	data: DoculaData,
): DoculaOutputCopy[] {
	const { sitePath, output } = target;
	const results: DoculaOutputCopy[] = [];

	/* v8 ignore next -- @preserve */
	for (const document of data.documents ?? []) {
		const sourceDir = path.posix.dirname(document.documentPath);
		const sourcePath = `${sitePath}/${sourceDir}`;
		if (!isPathWithinBasePath(sourcePath, sitePath)) {
			continue;
		}

		for (const asset of listContentAssets(options, sourcePath, output)) {
			if (
				document.markdown.includes(asset) &&
				isConfinedRegularFile(`${sourcePath}/${asset}`, sitePath)
			) {
				results.push({
					path: toOutputPath(
						path.posix.dirname(document.urlPath),
						toPosixPath(asset),
					),
					source: `${sourceDir}/${toPosixPath(asset)}`,
				});
			}
		}
	}

	return results;
}

/**
 * List the assets in a content folder. The list does not have the output
 * directory, because a build must not copy its own output.
 */
function listContentAssets(
	options: DoculaOptions,
	sourcePath: string,
	output: string,
	basePath?: string,
): string[] {
	const root = basePath ?? sourcePath;
	const results: string[] = [];

	/* v8 ignore start -- @preserve */
	if (!fs.existsSync(sourcePath)) {
		return results;
	}

	const files = fs.readdirSync(sourcePath);

	for (const file of files) {
		if (file.startsWith(".")) {
			continue;
		}
		/* v8 ignore stop */

		const fullPath = `${sourcePath}/${file}`;
		let stat: fs.Stats;
		try {
			stat = fs.lstatSync(fullPath);
		} catch {
			/* v8 ignore next -- @preserve */
			continue;
		}

		// Skip symbolic links to prevent exposing sensitive files
		/* v8 ignore next 3 -- @preserve */
		if (stat.isSymbolicLink()) {
			continue;
		}

		if (stat.isDirectory()) {
			if (path.resolve(fullPath) !== path.resolve(output)) {
				results.push(...listContentAssets(options, fullPath, output, root));
			}
		} else {
			const ext = path.extname(file).toLowerCase();
			if (options.allowedAssets.includes(ext)) {
				results.push(path.relative(root, fullPath));
			}
		}
	}

	return results;
}

export function mergeTemplateOverrides(
	options: DoculaOptions,
	console: DoculaConsole,
	resolvedTemplatePath: string,
	sitePath: string,
	templateName: string,
): string {
	// Only apply overrides for built-in templates (not custom templatePath)
	if (options.templatePath) {
		return resolvedTemplatePath;
	}

	const overrideDir = path.join(sitePath, "templates", templateName);
	const cacheDir = path.join(sitePath, ".cache", "templates", templateName);

	// Validate that resolved paths stay within sitePath to prevent path traversal
	if (
		!isPathWithinBasePath(overrideDir, sitePath) ||
		!isPathWithinBasePath(cacheDir, sitePath)
	) {
		return resolvedTemplatePath;
	}

	if (!fs.existsSync(overrideDir)) {
		return resolvedTemplatePath;
	}

	const templatesDir = path.join(sitePath, "templates");
	if (!isConfinedDirectory(templatesDir, sitePath)) {
		return resolvedTemplatePath;
	}

	if (!isConfinedDirectory(overrideDir, sitePath)) {
		console.warn(`Skip the symbolic link at ${overrideDir}`);
		return resolvedTemplatePath;
	}

	const cacheRoot = path.join(sitePath, ".cache");
	if (!isSafeCacheDirectory(sitePath, cacheRoot)) {
		return resolvedTemplatePath;
	}

	const cacheTemplatesDir = path.join(sitePath, ".cache", "templates");
	if (!isSafeCacheDirectory(sitePath, cacheTemplatesDir)) {
		return resolvedTemplatePath;
	}

	if (!isSafeCacheDirectory(sitePath, cacheDir)) {
		return resolvedTemplatePath;
	}

	const overrideFiles = listFilesRecursive(overrideDir);

	/* v8 ignore next 5 -- @preserve */
	if (overrideFiles.length > 0) {
		console.step("Applying template overrides...");
		for (const file of overrideFiles) {
			console.info(`Template override: ${file}`);
		}
	}

	ensureCacheInGitignore(options, console, sitePath);

	if (fs.existsSync(cacheDir)) {
		fs.rmSync(cacheDir, { recursive: true, force: true });
	}

	fs.mkdirSync(cacheDir, { recursive: true });
	copyDirectory(resolvedTemplatePath, cacheDir);
	copyDirectory(overrideDir, cacheDir);

	return cacheDir;
}
