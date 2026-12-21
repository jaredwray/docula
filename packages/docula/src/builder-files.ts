import fs from "node:fs";
import path from "node:path";
import type { Hashery } from "hashery";
import {
	ensureCacheInGitignore,
	hashFile,
	listFilesRecursive,
} from "./builder-cache.js";
import {
	assertInsideOutput,
	isConfinedDirectory,
	isConfinedRegularFile,
	isPathWithinBasePath,
	isSafeCacheDirectory,
} from "./builder-utils.js";
import type { DoculaConsole } from "./console.js";
import type { DoculaOptions } from "./options.js";
import type { DoculaData } from "./types.js";

export function copyDirectory(source: string, target: string): void {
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

export function copyPublicFolder(
	console: DoculaConsole,
	hash: Hashery,
	sitePath: string,
	output: string,
	previousAssets: Record<string, string>,
	currentAssets: Record<string, string>,
): void {
	const publicPath = `${sitePath}/public`;

	if (!fs.existsSync(publicPath)) {
		return;
	}

	if (!isConfinedDirectory(publicPath, sitePath)) {
		try {
			if (fs.lstatSync(publicPath).isSymbolicLink()) {
				console.warn(`Skip the symbolic link at ${publicPath}`);
			}
		} catch {
			// A missing public path needs no warning.
		}
		return;
	}

	console.step("Copying public folder...");

	const resolvedOutput = path.resolve(output);
	copyPublicDirectory(
		console,
		hash,
		publicPath,
		output,
		publicPath,
		resolvedOutput,
		previousAssets,
		currentAssets,
	);
}

export function copyPublicDirectory(
	console: DoculaConsole,
	hash: Hashery,
	source: string,
	target: string,
	basePath: string,
	output: string,
	previousAssets: Record<string, string>,
	currentAssets: Record<string, string>,
): void {
	const files = fs.readdirSync(source);

	for (const file of files) {
		const sourcePath = `${source}/${file}`;
		const targetPath = `${target}/${file}`;
		const relativePath = sourcePath.replace(`${basePath}/`, "");

		// Skip if source path is inside or equals the output path to prevent recursive copying
		const resolvedSourcePath = path.resolve(sourcePath);
		if (
			resolvedSourcePath === output ||
			resolvedSourcePath.startsWith(`${output}${path.sep}`)
		) {
			continue;
		}

		const stat = fs.lstatSync(sourcePath);

		// Skip symbolic links to prevent copying sensitive files
		/* v8 ignore next 3 -- @preserve */
		if (stat.isSymbolicLink()) {
			continue;
		}

		if (stat.isDirectory()) {
			assertInsideOutput(output, targetPath);
			fs.mkdirSync(targetPath, { recursive: true });
			copyPublicDirectory(
				console,
				hash,
				sourcePath,
				targetPath,
				basePath,
				output,
				previousAssets,
				currentAssets,
			);
		} else {
			const assetKey = `public/${relativePath}`;
			const fileHash = hashFile(hash, sourcePath);
			currentAssets[assetKey] = fileHash;

			// Skip copy if file hasn't changed
			if (previousAssets[assetKey] === fileHash && fs.existsSync(targetPath)) {
				continue;
			}

			assertInsideOutput(output, targetPath);
			fs.mkdirSync(target, { recursive: true });
			fs.copyFileSync(sourcePath, targetPath);
			console.fileCopied(relativePath);
		}
	}
}

export function copyDocumentSiblingAssets(
	options: DoculaOptions,
	data: DoculaData,
): void {
	/* v8 ignore next 4 -- @preserve */
	if (!data.documents) {
		return;
	}

	for (const document of data.documents) {
		const sourceDir = path.dirname(`${data.sitePath}/${document.documentPath}`);
		if (
			!isPathWithinBasePath(
				path.resolve(sourceDir),
				path.resolve(data.sitePath),
			)
		) {
			continue;
		}

		const outputDir = `${data.output}${path.dirname(document.urlPath)}`;
		assertInsideOutput(data.output, outputDir);
		const availableAssets = listContentAssets(options, sourceDir);

		for (const assetRelPath of availableAssets) {
			if (document.markdown.includes(assetRelPath)) {
				const source = path.join(sourceDir, assetRelPath);
				if (!isConfinedRegularFile(source, data.sitePath)) {
					continue;
				}

				const target = path.join(outputDir, assetRelPath);
				assertInsideOutput(data.output, target);
				fs.mkdirSync(path.dirname(target), { recursive: true });
				fs.copyFileSync(source, target);
			}
		}
	}
}

export function listContentAssets(
	options: DoculaOptions,
	sourcePath: string,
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
			results.push(...listContentAssets(options, fullPath, root));
		} else {
			const ext = path.extname(file).toLowerCase();
			if (options.allowedAssets.includes(ext)) {
				results.push(path.relative(root, fullPath));
			}
		}
	}

	return results;
}

export function copyDirectoryWithHashing(
	hash: Hashery,
	source: string,
	target: string,
	prefix: string,
	previousAssets: Record<string, string>,
	currentAssets: Record<string, string>,
	output: string,
): void {
	/* v8 ignore next 3 -- @preserve */
	if (!fs.existsSync(source)) {
		return;
	}

	const files = fs.readdirSync(source);
	for (const file of files) {
		/* v8 ignore next -- @preserve */
		if (file.startsWith(".")) {
			continue;
		}

		const sourcePath = `${source}/${file}`;
		const targetPath = `${target}/${file}`;
		/* v8 ignore next -- @preserve */
		const assetKey = prefix ? `${prefix}/${file}` : file;
		const stat = fs.lstatSync(sourcePath);

		/* v8 ignore next 3 -- @preserve */
		if (stat.isSymbolicLink()) {
			continue;
		}

		if (stat.isDirectory()) {
			assertInsideOutput(output, targetPath);
			copyDirectoryWithHashing(
				hash,
				sourcePath,
				targetPath,
				assetKey,
				previousAssets,
				currentAssets,
				output,
			);
		} else {
			const fileHash = hashFile(hash, sourcePath);
			currentAssets[assetKey] = fileHash;
			if (previousAssets[assetKey] === fileHash && fs.existsSync(targetPath)) {
				continue;
			}

			assertInsideOutput(output, targetPath);
			fs.mkdirSync(target, { recursive: true });
			fs.copyFileSync(sourcePath, targetPath);
		}
	}
}

export function copyContentAssets(
	options: DoculaOptions,
	sourcePath: string,
	targetPath: string,
): void {
	if (!fs.existsSync(sourcePath)) {
		return;
	}

	if (!isConfinedDirectory(sourcePath, options.sitePath)) {
		return;
	}

	const files = fs.readdirSync(sourcePath);

	for (const file of files) {
		/* v8 ignore next -- @preserve */
		if (file.startsWith(".")) {
			continue;
		}

		const source = `${sourcePath}/${file}`;
		const target = `${targetPath}/${file}`;
		const stat = fs.lstatSync(source);

		// Skip symbolic links to prevent copying sensitive files
		/* v8 ignore next 3 -- @preserve */
		if (stat.isSymbolicLink()) {
			continue;
		}

		if (stat.isDirectory()) {
			copyContentAssets(options, source, target);
		} else {
			const ext = path.extname(file).toLowerCase();
			if (options.allowedAssets.includes(ext)) {
				assertInsideOutput(options.output, target);
				fs.mkdirSync(targetPath, { recursive: true });
				fs.copyFileSync(source, target);
			}
		}
	}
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
