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
 * Join path segments into a path that is relative to the output directory.
 * The function removes empty segments, so a leading "/" has no effect.
 */
export function toOutputPath(...segments: string[]): string {
	return segments.join("/").split("/").filter(Boolean).join("/");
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
