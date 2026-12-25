import { renderAllApiPages, renderApiHomePage } from "./builder-api.js";
import {
	renderChangelogEntryPages,
	renderChangelogFeedJson,
	renderChangelogLatestFeedJson,
	renderChangelogPage,
} from "./builder-changelog.js";
import { renderLlmsFiles } from "./builder-llm.js";
import {
	renderDocsHomePage,
	renderDocsPages,
	renderIndexPage,
} from "./builder-pages.js";
import { renderSearchIndex } from "./builder-search.js";
import {
	renderFeedPage,
	renderRobotsPage,
	renderSiteMapPage,
} from "./builder-seo.js";
import { createTemplateRenderer } from "./template-engine.js";
import {
	type DoculaTemplateFiles,
	findTemplateFile,
	selectTemplates,
} from "./template-files.js";
import type {
	DoculaData,
	DoculaLogger,
	DoculaOutputFile,
	DoculaSiteOptions,
} from "./types.js";

export type DoculaRenderInput<Asset extends { path: string }> = {
	data: DoculaData;
	options: DoculaSiteOptions;
	templates: DoculaTemplateFiles;
	/**
	 * The template folder on the disk. Only an engine that does not accept
	 * partials reads it, for example EJS or Liquid.
	 */
	templatePath?: string;
	/**
	 * More files of the site, for example images. The result has each asset as
	 * it is, in its correct position.
	 */
	assets?: Asset[];
	logger?: DoculaLogger;
};

const ignoreMessage = () => {};
const silentLogger: DoculaLogger = {
	step: ignoreMessage,
	fileBuilt: ignoreMessage,
	error: ignoreMessage,
};

/**
 * Add the page templates to the site data. The site has an API page or a
 * changelog only if the template folder has a template for it.
 */
function selectPages(
	data: DoculaData,
	templates: DoculaTemplateFiles,
): DoculaData {
	const hasDocuments = Boolean(data.hasDocuments);
	const hasChangelog =
		Boolean(data.hasChangelog) &&
		findTemplateFile(templates, "changelog") !== undefined;
	const pageTemplates = selectTemplates(templates, hasDocuments, hasChangelog);
	return {
		...data,
		templates: pageTemplates,
		hasApi: Boolean(data.hasApi && pageTemplates.api),
		hasChangelog,
		enableSearch: Boolean(data.enableSearch) && (hasDocuments || hasChangelog),
	};
}

/**
 * Render each page and each feed, and put the assets in the list of files.
 * If two files have the same path, the last one has priority. This function
 * does not read or write the disk, unless the input has a `templatePath`.
 */
export async function renderSite<Asset extends { path: string } = never>(
	input: DoculaRenderInput<Asset>,
): Promise<Array<DoculaOutputFile | Asset>> {
	const { options, templates, assets = [], logger = silentLogger } = input;
	const data = selectPages(input.data, templates);
	const renderTemplate = createTemplateRenderer(templates, input.templatePath);
	const files: Array<DoculaOutputFile | Asset> = [];

	// Build the home page (index.html) based on content detection
	logger.step("Building pages...");
	if (data.hasReadme) {
		files.push(...(await renderIndexPage(renderTemplate, data)));
		logger.fileBuilt("index.html");
	} else if (data.hasDocuments) {
		files.push(...(await renderDocsHomePage(renderTemplate, data)));
		logger.fileBuilt("index.html");
	} else if (data.hasApi) {
		files.push(...(await renderApiHomePage(renderTemplate, data)));
		logger.fileBuilt("index.html");
	} else {
		logger.error(
			"No content found for the home page. " +
				"Add a README.md, docs/ folder, or api/swagger.json to your site directory.",
		);
	}

	// Build the sitemap (/sitemap.xml)
	files.push(...renderSiteMapPage(data, options));
	logger.fileBuilt("sitemap.xml");

	// Build the robots.txt (/robots.txt)
	files.push(...renderRobotsPage(data));
	logger.fileBuilt("robots.txt");

	// Build the RSS feed (/feed.xml)
	if (data.hasDocuments) {
		files.push(...renderFeedPage(data));
		logger.fileBuilt("feed.xml");
	}

	// Build the changelog JSON feeds (/changelog.json and /changelog-latest.json)
	// Require the changelog-entry template so feed URLs don't point to pages that were never built.
	if (data.hasChangelog && data.templates?.changelogEntry) {
		files.push(...renderChangelogFeedJson(data));
		logger.fileBuilt("changelog.json");
		files.push(...renderChangelogLatestFeedJson(data, options));
		logger.fileBuilt("changelog-latest.json");
	}

	if (data.hasDocuments) {
		logger.step("Building documentation pages...");
		files.push(...(await renderDocsPages(renderTemplate, data)));
		/* v8 ignore next 3 -- @preserve */
		for (const document of data.documents ?? []) {
			logger.fileBuilt(document.urlPath);
		}
	}

	// Build the API documentation page
	if (data.hasApi) {
		logger.step("Building API page...");
		files.push(...(await renderAllApiPages(renderTemplate, data)));
		logger.fileBuilt(`${options.apiPath}/index.html`);
	}

	// Build changelog pages (/changelog/index.html and /changelog/{slug}/index.html)
	if (data.hasChangelog) {
		logger.step("Building changelog...");
		files.push(...(await renderChangelogPage(renderTemplate, options, data)));
		logger.fileBuilt(`${options.changelogPath}/index.html`);
		files.push(...(await renderChangelogEntryPages(renderTemplate, data)));
		/* v8 ignore next 3 -- @preserve */
		for (const entry of data.changelogEntries ?? []) {
			logger.fileBuilt(`${options.changelogPath}/${entry.slug}/index.html`);
		}
	}

	// The assets come before the LLM files and the search index, so an asset
	// cannot replace those files
	files.push(...assets);

	// Build the LLM index/content files
	/* v8 ignore next 3 -- @preserve */
	if (options.enableLlmsTxt) {
		logger.step("Building LLM files...");
	}

	files.push(...(await renderLlmsFiles(options, logger, data)));

	// Build the search index (search-index.json) consumed by the client UI
	files.push(...renderSearchIndex(logger, data));

	return files;
}
