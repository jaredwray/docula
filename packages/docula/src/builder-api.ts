import fs from "node:fs";
import path from "node:path";
import type { Ecto } from "ecto";
import { Writr, type WritrOptions } from "writr";
import { type ApiSpecData, parseOpenApiSpec } from "./api-parser.js";
import { type DoculaOutputFile, toOutputPath } from "./builder-output.js";
import { resolveJsonLd, resolveOpenGraphData } from "./builder-seo.js";
import {
	buildAbsoluteSiteUrl,
	isPathWithinBasePath,
	isRemoteUrl,
} from "./builder-utils.js";
import { safeFetch } from "./safe-fetch.js";
import type { DoculaData } from "./types.js";

const writrOptions: WritrOptions = {
	throwOnEmitError: false,
	throwOnEmptyListeners: false,
};

export function resolveOpenApiSpecUrl(data: DoculaData): string | undefined {
	const specUrl = data.openApiSpecs?.[0]?.url;
	if (!specUrl) {
		return undefined;
	}

	if (isRemoteUrl(specUrl)) {
		return specUrl;
	}

	const normalizedPath = specUrl.startsWith("/") ? specUrl : `/${specUrl}`;
	return buildAbsoluteSiteUrl(data.siteUrl, normalizedPath);
}

/* v8 ignore next 6 -- @preserve */
export function resolveLocalOpenApiPath(data: DoculaData): string | undefined {
	const specUrl = data.openApiSpecs?.[0]?.url;
	if (!specUrl) {
		return undefined;
	}

	return resolveLocalOpenApiPathForSpec(data, specUrl);
}

export async function getSafeSiteOverrideFileContent(
	sitePath: string,
	fileName: "llms.txt" | "llms-full.txt",
): Promise<string | undefined> {
	const resolvedSitePath = path.resolve(sitePath);
	const candidatePath = path.resolve(sitePath, fileName);

	if (!isPathWithinBasePath(candidatePath, resolvedSitePath)) {
		return undefined;
	}

	let candidateStats: fs.Stats;
	try {
		candidateStats = await fs.promises.lstat(candidatePath);
	} catch {
		return undefined;
	}

	// Do not follow symbolic links for site-level llms override files.
	if (!candidateStats.isFile() || candidateStats.isSymbolicLink()) {
		return undefined;
	}

	let realSitePath: string;
	let realCandidatePath: string;
	try {
		realSitePath = await fs.promises.realpath(resolvedSitePath);
		realCandidatePath = await fs.promises.realpath(candidatePath);
	} catch {
		/* v8 ignore next -- realpath only throws on ENOENT/race after a successful lstat; defensive -- @preserve */
		return undefined;
	}

	/* v8 ignore next 3 -- llms override uses a fixed single-component filename, so no intermediate symlink can make a regular file's realpath escape the (consistently resolved) site path; defensive TOCTOU guard -- @preserve */
	if (!isPathWithinBasePath(realCandidatePath, realSitePath)) {
		return undefined;
	}

	return fs.promises.readFile(realCandidatePath, "utf8");
}

export async function getSafeLocalOpenApiSpec(
	data: DoculaData,
): Promise<{ sourcePath: string; content: string } | undefined> {
	const specUrl = data.openApiSpecs?.[0]?.url;
	if (!specUrl) {
		return undefined;
	}

	return getSafeLocalOpenApiSpecForSpec(data, specUrl);
}

export function resolveLocalOpenApiPathForSpec(
	data: DoculaData,
	specUrl: string,
): string | undefined {
	if (isRemoteUrl(specUrl)) {
		return undefined;
	}

	const urlWithoutQuery = specUrl.split(/[?#]/)[0];
	/* v8 ignore next 3 -- @preserve */
	if (!urlWithoutQuery) {
		return undefined;
	}

	const normalizedPath = urlWithoutQuery.startsWith("/")
		? urlWithoutQuery.slice(1)
		: urlWithoutQuery;
	return path.join(data.sitePath, normalizedPath);
}

export async function getSafeLocalOpenApiSpecForSpec(
	data: DoculaData,
	specUrl: string,
): Promise<{ sourcePath: string; content: string } | undefined> {
	const localPath = resolveLocalOpenApiPathForSpec(data, specUrl);
	if (!localPath) {
		return undefined;
	}

	const resolvedSitePath = path.resolve(data.sitePath);
	const resolvedLocalPath = path.resolve(localPath);

	if (!isPathWithinBasePath(resolvedLocalPath, resolvedSitePath)) {
		return undefined;
	}

	let localStats: fs.Stats;
	try {
		localStats = await fs.promises.lstat(resolvedLocalPath);
		/* v8 ignore next 3 -- @preserve */
	} catch {
		return undefined;
	}

	if (!localStats.isFile() || localStats.isSymbolicLink()) {
		return undefined;
	}

	let realSitePath: string;
	let realLocalPath: string;
	try {
		realSitePath = await fs.promises.realpath(resolvedSitePath);
		realLocalPath = await fs.promises.realpath(resolvedLocalPath);
	} catch {
		/* v8 ignore next -- realpath only throws on ENOENT/race after a successful lstat; defensive -- @preserve */
		return undefined;
	}

	if (!isPathWithinBasePath(realLocalPath, realSitePath)) {
		return undefined;
	}

	const content = (await fs.promises.readFile(realLocalPath, "utf8")).trim();
	return { sourcePath: realLocalPath, content };
}

export function resolveSpecUrl(data: DoculaData, specUrl: string): string {
	if (isRemoteUrl(specUrl)) {
		return specUrl;
	}

	const normalizedPath = specUrl.startsWith("/") ? specUrl : `/${specUrl}`;
	return buildAbsoluteSiteUrl(data.siteUrl, normalizedPath);
}

async function parseAndRenderSpec(
	data: DoculaData,
	specUrl: string,
): Promise<ApiSpecData | undefined> {
	let apiSpec: ApiSpecData | undefined;
	const localSpec = await getSafeLocalOpenApiSpecForSpec(data, specUrl);
	if (localSpec) {
		apiSpec = parseOpenApiSpec(localSpec.content);
		/* v8 ignore next 9 -- @preserve */
	} else if (isRemoteUrl(specUrl)) {
		try {
			const response = await safeFetch(specUrl);
			const specContent = await response.text();
			apiSpec = parseOpenApiSpec(specContent);
		} catch {
			// If remote fetch fails (network error, SSRF block, timeout), render page without parsed spec
		}
	}

	// Render Markdown descriptions to HTML
	/* v8 ignore next -- @preserve */
	if (apiSpec) {
		apiSpec.info.description = new Writr(
			apiSpec.info.description,
			writrOptions,
		).renderSync();
		for (const group of apiSpec.groups) {
			group.description = new Writr(
				group.description,
				writrOptions,
			).renderSync();
			for (const op of group.operations) {
				op.description = new Writr(op.description, writrOptions).renderSync();
			}
		}
	}

	return apiSpec;
}

/**
 * A rendered API page and the local spec files that the page loads at run
 * time. The build copies each spec file next to the URL that the page uses.
 */
type RenderedApi = {
	content: string;
	specFiles: DoculaOutputFile[];
};

async function renderCombinedApi(
	ecto: Ecto,
	data: DoculaData,
): Promise<RenderedApi> {
	/* v8 ignore next 3 -- @preserve */
	if (!data.templates?.api) {
		throw new Error("No API template found");
	}

	const specs = data.openApiSpecs ?? [];

	// Parse all specs and list the local swagger files
	const specFiles: DoculaOutputFile[] = [];
	const apiSpecs: Array<{
		specName: string;
		apiSpec: ApiSpecData | undefined;
		specUrl: string;
	}> = [];
	for (const spec of specs) {
		// Use the safe spec resolver to validate the path (prevents traversal/symlink attacks)
		const safeSpec = await getSafeLocalOpenApiSpecForSpec(data, spec.url);
		if (safeSpec) {
			// Derive the output directory from the URL's parent path
			const urlDir = spec.url.replace(/[?#].*$/, "").replace(/\/[^/]+$/, "");
			specFiles.push({
				path: toOutputPath(urlDir, "swagger.json"),
				source: safeSpec.sourcePath,
			});
		}

		const apiSpec = await parseAndRenderSpec(data, spec.url);
		apiSpecs.push({
			specName: spec.name,
			apiSpec,
			specUrl: resolveSpecUrl(data, spec.url),
		});
	}

	const apiTemplate = `${data.templatePath}/${data.templates.api}`;
	const content = await ecto.renderFromFile(
		apiTemplate,
		{
			...data,
			apiSpecs,
			// Backward compat: set single apiSpec for single-spec sites
			apiSpec: apiSpecs[0]?.apiSpec,
			specUrl: apiSpecs[0]?.specUrl,
			...resolveOpenGraphData(data, `/${data.apiPath}/`),
			jsonLd: resolveJsonLd("api", data, `/${data.apiPath}/`),
		},
		data.templatePath,
	);
	return { content, specFiles };
}

async function renderApi(ecto: Ecto, data: DoculaData): Promise<RenderedApi> {
	if (!data.openApiSpecs?.[0]?.url || !data.templates?.api) {
		throw new Error("No API template or openApiUrl found");
	}

	return renderCombinedApi(ecto, data);
}

/**
 * Put the local spec files before the API page.
 */
function toApiFiles(
	rendered: RenderedApi,
	pagePath: string,
): DoculaOutputFile[] {
	return [...rendered.specFiles, { path: pagePath, content: rendered.content }];
}

export async function renderCombinedApiContent(
	ecto: Ecto,
	data: DoculaData,
): Promise<string> {
	return (await renderCombinedApi(ecto, data)).content;
}

export async function renderApiContent(
	ecto: Ecto,
	data: DoculaData,
): Promise<string> {
	return (await renderApi(ecto, data)).content;
}

export async function renderAllApiPages(
	ecto: Ecto,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (
		!data.openApiSpecs ||
		data.openApiSpecs.length === 0 ||
		!data.templates?.api
	) {
		return [];
	}

	return toApiFiles(
		await renderCombinedApi(ecto, data),
		toOutputPath(data.apiPath, "index.html"),
	);
}

export async function renderApiPage(
	ecto: Ecto,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (!data.openApiSpecs?.[0]?.url || !data.templates?.api) {
		return [];
	}

	return toApiFiles(
		await renderApi(ecto, data),
		toOutputPath(data.apiPath, "index.html"),
	);
}

export async function renderApiHomePage(
	ecto: Ecto,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	return toApiFiles(await renderApi(ecto, data), "index.html");
}
