import {
	getChangelogEntries,
	getReleasesAsChangelogEntries,
} from "./builder-changelog.js";
import { getDocuments, getSections } from "./builder-documents.js";
import { buildGtmEnvironmentParams, buildUrlPath } from "./builder-utils.js";
import type { DoculaSiteFiles } from "./site-files.js";
import {
	type DoculaTemplateFiles,
	findTemplateFile,
	selectTemplates,
} from "./template-files.js";
import type {
	DoculaChangelogEntry,
	DoculaData,
	DoculaOpenApiSpecEntry,
	DoculaSiteOptions,
	GithubData,
} from "./types.js";

export type DoculaSiteInput = {
	options: DoculaSiteOptions;
	templatePath: string;
	files: DoculaSiteFiles;
	templates: DoculaTemplateFiles;
	/** The text of the project README. The home page uses it. */
	readme?: string;
	/** The path of the favicon, relative to the site folder. */
	favicon?: string;
	openApiSpecs: DoculaOpenApiSpecEntry[];
	github?: GithubData;
	/** Change the changelog entries that come from the GitHub releases. */
	onReleaseEntries: (
		entries: DoculaChangelogEntry[],
	) => Promise<DoculaChangelogEntry[]>;
};

/**
 * Make the data of the site from its files and its options. This function
 * does not read the disk or the network.
 */
export async function createSiteData(
	input: DoculaSiteInput,
): Promise<DoculaData> {
	const { options, files, templates, readme, favicon } = input;
	const siteReadmeContent = files.get("README.md")?.content;

	const data: DoculaData = {
		siteUrl: options.siteUrl,
		siteTitle: options.siteTitle,
		siteDescription: options.siteDescription,
		sitePath: options.sitePath,
		templatePath: input.templatePath,
		output: options.output,
		githubPath: options.githubPath,
		sections: options.sections,
		hasReadme: siteReadmeContent !== undefined || readme !== undefined,
		hasRobotsTxt: files.has("robots.txt"),
		readmeContent: readme,
		siteReadmeContent,
		announcementContent: files.get("announcement.md")?.content,
		themeMode: options.themeMode,
		cookieAuth: options.cookieAuth,
		headerLinks: options.headerLinks,
		googleTagManager: options.googleTagManager,
		isGtag: options.googleTagManager?.startsWith("G-") ?? false,
		googleTagManagerParams: buildGtmEnvironmentParams(
			options.googleTagManagerAuth,
			options.googleTagManagerEnv,
		),
		enableLlmsTxt: options.enableLlmsTxt,
		llmsTxtOverride: files.get("llms.txt")?.content,
		llmsFullTxtOverride: files.get("llms-full.txt")?.content,
		homeUrl: options.homeUrl,
		baseUrl: options.baseUrl,
		docsPath: options.docsPath,
		apiPath: options.apiPath,
		changelogPath: options.changelogPath,
		docsUrl: buildUrlPath(options.baseUrl, options.docsPath),
		apiUrl: buildUrlPath(options.baseUrl, options.apiPath),
		changelogUrl: buildUrlPath(options.baseUrl, options.changelogPath),
		editPageUrl: options.editPageUrl,
		openGraph: options.openGraph,
		openApiSpecs: input.openApiSpecs,
		github: input.github,
	};

	if (favicon) {
		data.faviconUrl = buildUrlPath(options.baseUrl, favicon);
	}

	data.documents = getDocuments(files, data, options);
	// Get the sections
	data.sections = getSections(files, options);

	data.hasDocuments = data.documents?.length > 0;
	data.hasFeed = data.hasDocuments;

	// Get file-based changelog entries
	const fileChangelogEntries = getChangelogEntries(files, options);

	// Check if a changelog template exists
	const hasChangelogTemplate =
		findTemplateFile(templates, "changelog") !== undefined;

	// Merge release-based changelog entries if enabled
	let allChangelogEntries = [...fileChangelogEntries];
	if (
		options.enableReleaseChangelog &&
		hasChangelogTemplate &&
		data.github?.releases &&
		Array.isArray(data.github.releases) &&
		data.github.releases.length > 0
	) {
		const releaseEntries = getReleasesAsChangelogEntries(
			// biome-ignore lint/suspicious/noExplicitAny: GitHub release objects
			data.github.releases as any[],
			options,
		);

		allChangelogEntries = [
			...allChangelogEntries,
			...(await input.onReleaseEntries(releaseEntries)),
		];
	}

	// Sort merged entries by date descending (newest first), invalid dates go to the end
	allChangelogEntries.sort((a, b) => {
		const dateA = new Date(a.date).getTime();
		const dateB = new Date(b.date).getTime();
		if (Number.isNaN(dateA) && Number.isNaN(dateB)) {
			return 0;
		}

		if (Number.isNaN(dateA)) {
			return 1;
		}

		if (Number.isNaN(dateB)) {
			return -1;
		}

		return dateB - dateA;
	});

	data.changelogEntries = allChangelogEntries;
	data.hasChangelog = allChangelogEntries.length > 0 && hasChangelogTemplate;

	// Search is available when enabled and there is indexable content
	// (documentation pages and/or changelog entries).
	data.enableSearch = Boolean(
		options.enableSearch && (data.hasDocuments || data.hasChangelog),
	);

	// Get the templates to use
	data.templates = selectTemplates(
		templates,
		data.hasDocuments,
		data.hasChangelog,
	);
	data.hasApi = input.openApiSpecs.length > 0 && Boolean(data.templates.api);

	// Set lastModified for pages without a specific source file (home, changelog listing, API)
	data.lastModified = new Date().toISOString().split("T")[0];

	return data;
}
