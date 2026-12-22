import type { ApiSpecData } from "./api-parser.js";

export type DoculaCookieAuth = {
	loginUrl: string;
	logoutUrl?: string;
	authCheckUrl?: string;
	authCheckMethod?: string;
	authCheckUserPath?: string;
};

export type DoculaHeaderLink = {
	label: string;
	url: string;
	icon?: string;
};

export type DoculaOpenGraph = {
	title?: string;
	description?: string;
	image?: string;
	url?: string;
	type?: string;
	siteName?: string;
	twitterCard?: string;
};

export type GithubData = {
	releases: Record<string, unknown>;
	contributors: Record<string, unknown>;
};

/**
 * The options that the render code reads. `DoculaOptions` in `options.ts` has
 * these options and the options of the CLI.
 */
export type DoculaSiteOptions = {
	siteUrl: string;
	siteTitle: string;
	siteDescription: string;
	sitePath: string;
	output: string;
	githubPath: string;
	sections?: DoculaSection[];
	themeMode?: "light" | "dark";
	cookieAuth?: DoculaCookieAuth;
	headerLinks?: DoculaHeaderLink[];
	googleTagManager?: string;
	googleTagManagerAuth?: string;
	googleTagManagerEnv?: string;
	enableLlmsTxt: boolean;
	enableReleaseChangelog: boolean;
	enableSearch: boolean;
	changelogPerPage: number;
	homeUrl?: string;
	baseUrl: string;
	docsPath: string;
	apiPath: string;
	changelogPath: string;
	editPageUrl?: string;
	openGraph?: DoculaOpenGraph;
};

/**
 * The messages that the render code sends. `DoculaConsole` has these methods.
 */
export type DoculaLogger = {
	step(message: string): void;
	fileBuilt(filePath: string): void;
	error(message: string): void;
};

/**
 * A file that a build copies as it is.
 *
 * `path` is relative to the output directory. `source` is relative to the
 * site folder, or to the template folder when `root` is "template". Each path
 * uses "/" as the separator.
 */
export type DoculaOutputCopy = {
	path: string;
	source: string;
	root?: "template";
	/**
	 * True when the file did not change after the last build. The writer then
	 * keeps the file that is in the output directory.
	 */
	unchanged?: boolean;
};

/**
 * A file that a build puts in the output directory.
 *
 * `path` is relative to the output directory and uses "/" as the separator.
 * A file has `content` when the build rendered its text.
 */
export type DoculaOutputFile =
	{ path: string; content: string } | DoculaOutputCopy;

/**
 * A local OpenAPI spec file of the site.
 */
export type DoculaOpenApiSpecFile = {
	/** The path of the file. The path is relative to the site folder. */
	path: string;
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
	/** The text of a remote spec. The build sets this field. */
	remoteContent?: string;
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
	cookieAuth?: DoculaCookieAuth;
	headerLinks?: DoculaHeaderLink[];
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
