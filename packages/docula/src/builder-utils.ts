import fs from "node:fs";
import path from "node:path";

export function buildUrlPath(...segments: (string | undefined)[]): string {
	const cleaned = segments
		.filter((s): s is string => Boolean(s))
		.map((s) => {
			let start = 0;
			let end = s.length;
			while (start < end && s[start] === "/") start++;
			while (end > start && s[end - 1] === "/") end--;
			return s.slice(start, end);
		});
	return `/${cleaned.filter(Boolean).join("/")}`;
}

export function buildAbsoluteSiteUrl(siteUrl: string, urlPath: string): string {
	const normalizedSiteUrl = siteUrl.endsWith("/")
		? siteUrl.slice(0, -1)
		: siteUrl;
	/* v8 ignore next -- @preserve */
	const normalizedPath = urlPath.startsWith("/") ? urlPath : `/${urlPath}`;
	return `${normalizedSiteUrl}${normalizedPath}`;
}

export function normalizePathForUrl(urlPath: string): string {
	if (urlPath.endsWith("index.html")) {
		return urlPath.slice(0, -10);
	}

	return urlPath;
}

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
 * Return true when value contains a `..` path segment.
 * Empty values are safe. Callers use this for output subdirectory names.
 */
export function hasUnsafePathSegment(value: string): boolean {
	if (value === "") {
		return false;
	}

	return value.split(/[\\/]/).some((segment) => segment === "..");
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

function isSymbolicLink(filePath: string): boolean {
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

export function escapeXml(value: string | undefined): string {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

export function summarizeMarkdown(markdown: string, maxLength = 240): string {
	const plainText = markdown
		.replace(/^#{1,6}\s+.*$/gm, " ")
		.replace(/^\s*[-*+]\s+/gm, " ")
		.replace(/^\s*---+\s*$/gm, " ")
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/[*_~>#]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

	if (plainText.length <= maxLength) {
		return plainText;
	}

	return `${plainText.slice(0, maxLength).trimEnd()}...`;
}

export function isRemoteUrl(url: string): boolean {
	return /^https?:\/\//i.test(url);
}

/**
 * Encode a value for use in a URL query string. Unlike `encodeURIComponent`,
 * this also escapes single quotes, so the result is safe to inject into a
 * single-quoted JavaScript string literal (e.g., inline template scripts)
 * where a raw quote would break the string.
 */
function encodeQueryStringValue(value: string): string {
	return encodeURIComponent(value).replace(/'/g, "%27");
}

/**
 * Build the extra query string appended to Google Tag Manager URLs when
 * targeting a GTM environment. A GTM environment is identified by both an
 * auth token and an environment name, so this returns `undefined` unless
 * both are set.
 */
export function buildGtmEnvironmentParams(
	auth?: string,
	env?: string,
): string | undefined {
	if (!auth || !env) {
		return undefined;
	}
	return `&gtm_auth=${encodeQueryStringValue(
		auth,
	)}&gtm_preview=${encodeQueryStringValue(env)}&gtm_cookies_win=x`;
}
