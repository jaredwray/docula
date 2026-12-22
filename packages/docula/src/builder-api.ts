import { Writr, type WritrOptions } from "writr";
import { type ApiSpecData, parseOpenApiSpec } from "./api-parser.js";
import { resolveJsonLd, resolveOpenGraphData } from "./builder-seo.js";
import {
	buildAbsoluteSiteUrl,
	buildUrlPath,
	isRemoteUrl,
	toOutputPath,
} from "./builder-utils.js";
import type { DoculaRenderTemplate } from "./template-engine.js";
import type {
	DoculaData,
	DoculaOpenApiSpecEntry,
	DoculaOutputFile,
} from "./types.js";

const writrOptions: WritrOptions = {
	throwOnEmitError: false,
	throwOnEmptyListeners: false,
};

/**
 * Give the path of the published copy of a local spec file. The path is
 * relative to the output directory. The copy always has the name
 * `swagger.json`, and it is in the folder that the spec URL names.
 */
function toSpecOutputPath(specUrl: string): string {
	const urlDir = specUrl.replace(/[?#].*$/, "").replace(/\/[^/]+$/, "");
	return toOutputPath(urlDir, "swagger.json");
}

/**
 * Give the absolute URL of a spec. For a local spec file, it is the URL of
 * the published copy.
 */
export function resolveSpecUrl(
	data: DoculaData,
	spec: DoculaOpenApiSpecEntry,
): string {
	if (spec.file) {
		return buildAbsoluteSiteUrl(
			data.siteUrl,
			buildUrlPath(data.baseUrl, toSpecOutputPath(spec.url)),
		);
	}

	if (isRemoteUrl(spec.url)) {
		return spec.url;
	}

	const normalizedPath = spec.url.startsWith("/") ? spec.url : `/${spec.url}`;
	return buildAbsoluteSiteUrl(data.siteUrl, normalizedPath);
}

export function resolveOpenApiSpecUrl(data: DoculaData): string | undefined {
	const spec = data.openApiSpecs?.[0];
	return spec?.url ? resolveSpecUrl(data, spec) : undefined;
}

function parseAndRenderSpec(
	spec: DoculaOpenApiSpecEntry,
): ApiSpecData | undefined {
	const content = spec.file?.content ?? spec.remoteContent;
	const apiSpec = content === undefined ? undefined : parseOpenApiSpec(content);

	// Render Markdown descriptions to HTML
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
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
	specs: DoculaOpenApiSpecEntry[],
	apiTemplate: string,
): Promise<RenderedApi> {
	// Parse all specs and list the local swagger files
	const specFiles: DoculaOutputFile[] = [];
	const apiSpecs: Array<{
		specName: string;
		apiSpec: ApiSpecData | undefined;
		specUrl: string;
	}> = [];
	for (const spec of specs) {
		if (spec.file) {
			specFiles.push({
				path: toSpecOutputPath(spec.url),
				source: spec.file.path,
			});
		}

		const apiSpec = parseAndRenderSpec(spec);
		apiSpecs.push({
			specName: spec.name,
			apiSpec,
			specUrl: resolveSpecUrl(data, spec),
		});
	}

	const content = await renderTemplate(apiTemplate, {
		...data,
		apiSpecs,
		// Backward compat: set single apiSpec for single-spec sites
		apiSpec: apiSpecs[0]?.apiSpec,
		specUrl: apiSpecs[0]?.specUrl,
		...resolveOpenGraphData(data, `/${data.apiPath}/`),
		jsonLd: resolveJsonLd("api", data, `/${data.apiPath}/`),
	});
	return { content, specFiles };
}

async function renderApi(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<RenderedApi> {
	if (!data.openApiSpecs?.[0]?.url || !data.templates?.api) {
		throw new Error("No API template or openApiUrl found");
	}

	return renderCombinedApi(
		renderTemplate,
		data,
		data.openApiSpecs,
		data.templates.api,
	);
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

export async function renderApiContent(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<string> {
	return (await renderApi(renderTemplate, data)).content;
}

export async function renderAllApiPages(
	renderTemplate: DoculaRenderTemplate,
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
		await renderCombinedApi(
			renderTemplate,
			data,
			data.openApiSpecs,
			data.templates.api,
		),
		toOutputPath(data.apiPath, "index.html"),
	);
}

export async function renderApiPage(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (!data.openApiSpecs?.[0]?.url || !data.templates?.api) {
		return [];
	}

	return toApiFiles(
		await renderApi(renderTemplate, data),
		toOutputPath(data.apiPath, "index.html"),
	);
}

export async function renderApiHomePage(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	return toApiFiles(await renderApi(renderTemplate, data), "index.html");
}
