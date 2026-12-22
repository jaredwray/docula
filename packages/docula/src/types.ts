import type { ApiSpecData } from "./api-parser.js";
import type { GithubData } from "./github.js";
import type { DoculaOpenGraph } from "./options.js";

/**
 * A local OpenAPI spec file of the site.
 */
export type DoculaOpenApiSpecFile = {
	/** The path of the file. The path is relative to the site folder. */
	path: string;
	/** The real path of the file on the disk. */
	realPath: string;
	/** The text of the file, without the white space at its start and end. */
	content: string;
};

export type DoculaOpenApiSpecEntry = {
	name: string;
	url: string;
	order?: number;
	apiSpec?: ApiSpecData;
	/** The local spec file that `url` names. The build sets this field. */
	file?: DoculaOpenApiSpecFile;
};

export type DoculaChangelogEntry = {
	title: string;
	date: string;
	formattedDate: string;
	tag?: string;
	tagClass?: string;
	slug: string;
	content: string;
	generatedHtml: string;
	preview: string;
	draft?: boolean;
	previewImage?: string;
	urlPath: string;
	lastModified: string;
	description?: string;
	keywords?: string[];
	ogTitle?: string;
	ogDescription?: string;
};

export type DoculaData = {
	siteUrl: string;
	siteTitle: string;
	siteDescription: string;
	sitePath: string;
	templatePath: string;
	output: string;
	githubPath?: string;
	github?: GithubData;
	templates?: DoculaTemplates;
	hasDocuments?: boolean;
	hasChangelog?: boolean;
	sections?: DoculaSection[];
	documents?: DoculaDocument[];
	sidebarItems?: DoculaSection[];
	announcement?: string;
	/** The Markdown text of `announcement.md` in the site folder. */
	announcementContent?: string;
	hasApi?: boolean;
	apiSpec?: ApiSpecData;
	openApiSpecs?: DoculaOpenApiSpecEntry[];
	changelogEntries?: DoculaChangelogEntry[];
	hasReadme?: boolean;
	/** True when the site folder has a `robots.txt` file. */
	hasRobotsTxt?: boolean;
	/** The Markdown text of the project README that `autoReadme` found. */
	readmeContent?: string;
	/** The Markdown text of `README.md` in the site folder. */
	siteReadmeContent?: string;
	readmeMetadata?: {
		description?: string;
		keywords?: string[];
		ogTitle?: string;
		ogDescription?: string;
	};
	themeMode?: string;
	cookieAuth?: {
		loginUrl: string;
		logoutUrl?: string;
		authCheckUrl?: string;
		authCheckMethod?: string;
		authCheckUserPath?: string;
	};
	headerLinks?: Array<{
		label: string;
		url: string;
		icon?: string;
	}>;
	googleTagManager?: string;
	isGtag?: boolean;
	googleTagManagerParams?: string;
	enableLlmsTxt?: boolean;
	/** The text of `llms.txt` in the site folder. It replaces the generated file. */
	llmsTxtOverride?: string;
	/** The text of `llms-full.txt` in the site folder. It replaces the generated file. */
	llmsFullTxtOverride?: string;
	enableSearch?: boolean;
	hasFeed?: boolean;
	lastModified?: string;
	homeUrl?: string;
	baseUrl: string;
	docsPath: string;
	apiPath: string;
	changelogPath: string;
	docsUrl: string;
	apiUrl: string;
	changelogUrl: string;
	editPageUrl?: string;
	openGraph?: DoculaOpenGraph;
	faviconUrl?: string;
};

export type DoculaTemplates = {
	home: string;
	docPage?: string;
	api?: string;
	changelog?: string;
	changelogEntry?: string;
};

export type DoculaSection = {
	name: string;
	order?: number;
	path: string;
	children?: DoculaSection[];
};

export type DoculaDocument = {
	title: string;
	navTitle: string;
	description: string;
	order?: number;
	section?: string;
	keywords: string[];
	content: string;
	markdown: string;
	generatedHtml: string;
	/** The path of the source file, relative to the site folder. */
	documentPath: string;
	urlPath: string;
	isRoot: boolean;
	lastModified: string;
	ogTitle?: string;
	ogDescription?: string;
	ogImage?: string;
};

export type BuildManifest = {
	version: 1;
	configHash: string;
	templateHash: string;
	docs: Record<string, string>;
	changelog: Record<string, string>;
	assets: Record<string, string>;
};
