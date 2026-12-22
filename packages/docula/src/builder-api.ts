import type { Ecto } from "ecto";
import { Writr, type WritrOptions } from "writr";
import { type ApiSpecData, parseOpenApiSpec } from "./api-parser.js";
import { type DoculaOutputFile, toOutputPath } from "./builder-output.js";
import { resolveJsonLd, resolveOpenGraphData } from "./builder-seo.js";
import { buildAbsoluteSiteUrl, isRemoteUrl } from "./builder-utils.js";
import { safeFetch } from "./safe-fetch.js";
import type { DoculaData, DoculaOpenApiSpecEntry } from "./types.js";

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

export function resolveSpecUrl(data: DoculaData, specUrl: string): string {
	if (isRemoteUrl(specUrl)) {
		return specUrl;
	}

	const normalizedPath = specUrl.startsWith("/") ? specUrl : `/${specUrl}`;
	return buildAbsoluteSiteUrl(data.siteUrl, normalizedPath);
}

async function parseAndRenderSpec(
	spec: DoculaOpenApiSpecEntry,
): Promise<ApiSpecData | undefined> {
	let apiSpec: ApiSpecData | undefined;
	if (spec.file) {
		apiSpec = parseOpenApiSpec(spec.file.content);
		/* v8 ignore next 9 -- @preserve */
	} else if (isRemoteUrl(spec.url)) {
		try {
			const response = await safeFetch(spec.url);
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
		if (spec.file) {
			// Derive the output directory from the URL's parent path
			const urlDir = spec.url.replace(/[?#].*$/, "").replace(/\/[^/]+$/, "");
			specFiles.push({
				path: toOutputPath(urlDir, "swagger.json"),
				source: spec.file.path,
			});
		}

		const apiSpec = await parseAndRenderSpec(spec);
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
