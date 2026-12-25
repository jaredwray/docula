import fs from "node:fs";
import path from "node:path";

export function isPathWithinBasePath(
	candidatePath: string,
	basePath: string,
): boolean {
	const relativePath = path.relative(
		path.resolve(basePath),
		path.resolve(candidatePath),
	);

	return (
		relativePath === "" ||
		(relativePath !== ".." &&
			!relativePath.startsWith(`..${path.sep}`) &&
			!path.isAbsolute(relativePath))
	);
}

/**
 * Return true when filePath is a regular file and its real path stays
 * inside basePath. Symbolic links return false.
 */
export function isConfinedRegularFile(
	filePath: string,
	basePath: string,
): boolean {
	try {
		const stats = fs.lstatSync(filePath);
		if (!stats.isFile() || stats.isSymbolicLink()) {
			return false;
		}

		const realFile = fs.realpathSync(filePath);
		const realBase = fs.realpathSync(basePath);
		return isPathWithinBasePath(realFile, realBase);
	} catch {
		return false;
	}
}

/**
 * Return true when dirPath is a real directory and its real path stays
 * inside basePath. Symbolic links return false.
 */
export function isConfinedDirectory(
	dirPath: string,
	basePath: string,
): boolean {
	try {
		const stats = fs.lstatSync(dirPath);
		if (!stats.isDirectory() || stats.isSymbolicLink()) {
			return false;
		}

		const realDir = fs.realpathSync(dirPath);
		const realBase = fs.realpathSync(basePath);
		return isPathWithinBasePath(realDir, realBase);
	} catch {
		return false;
	}
}

export function isSymbolicLink(filePath: string): boolean {
	try {
		return fs.lstatSync(filePath).isSymbolicLink();
	} catch {
		return false;
	}
}

function rejectOutputSymlinks(output: string, candidate: string): void {
	if (isSymbolicLink(output)) {
		throw new Error(`Output path leaves the output directory: ${candidate}`);
	}

	const relativePath = path.relative(output, candidate);
	if (relativePath === "") {
		return;
	}

	let current = output;
	for (const segment of relativePath.split(path.sep)) {
		current = path.join(current, segment);
		if (isSymbolicLink(current)) {
			throw new Error(`Output path leaves the output directory: ${candidate}`);
		}

		try {
			fs.lstatSync(current);
		} catch {
			break;
		}
	}
}

export function assertInsideOutput(output: string, candidate: string): string {
	const resolvedOutput = path.resolve(output);
	const resolvedCandidate = path.resolve(candidate);
	if (!isPathWithinBasePath(resolvedCandidate, resolvedOutput)) {
		throw new Error(`Output path leaves the output directory: ${candidate}`);
	}

	rejectOutputSymlinks(resolvedOutput, resolvedCandidate);
	return resolvedCandidate;
}

/**
 * Throw when the output root or a site path component above it is a
 * symbolic link.
 */
export function assertSafeOutputRoot(sitePath: string, output: string): void {
	const resolvedSite = path.resolve(sitePath);
	const resolvedOutput = path.resolve(output);
	assertInsideOutput(resolvedOutput, resolvedOutput);

	if (!isPathWithinBasePath(resolvedOutput, resolvedSite)) {
		return;
	}

	const relativePath = path.relative(resolvedSite, resolvedOutput);
	if (relativePath === "") {
		return;
	}

	let current = resolvedSite;
	for (const segment of relativePath.split(path.sep)) {
		current = path.join(current, segment);
		if (isSymbolicLink(current)) {
			throw new Error(
				`Output path leaves the output directory: ${resolvedOutput}`,
			);
		}
	}
}

export function removeSymbolicLink(filePath: string): void {
	try {
		if (fs.lstatSync(filePath).isSymbolicLink()) {
			fs.unlinkSync(filePath);
		}
	} catch {
		// A missing path needs no removal.
	}
}

/**
 * Return true when a cache directory is missing or is a real directory
 * inside the site root.
 */
export function isSafeCacheDirectory(
	sitePath: string,
	cachePath: string,
): boolean {
	try {
		fs.lstatSync(cachePath);
	} catch {
		return true;
	}

	return isConfinedDirectory(cachePath, sitePath);
}

export function toPosixPath(filePath: string): string {
	return filePath.replaceAll(path.sep, path.posix.sep);
}

/**
 * Return true when value contains a `..` path segment.
 * Empty values are safe. Callers use this for output subdirectory names.
 */
export function hasUnsafePathSegment(value: string): boolean {
	if (value === "") {
		return false;
	}

	return value.split(/[\\/]/).some((segment) => segment === "..");
}
