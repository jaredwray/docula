import type { DoculaSiteOptions } from "./types.js";

/**
 * The site options that a site has when its configuration does not set them.
 */
export const defaultSiteOptions: DoculaSiteOptions = {
	siteUrl: "https://docula.org",
	siteTitle: "docula",
	siteDescription: "Beautiful Website for Your Projects",
	githubPath: "",
	enableLlmsTxt: true,
	enableReleaseChangelog: true,
	enableSearch: true,
	changelogPerPage: 20,
	baseUrl: "",
	docsPath: "docs",
	apiPath: "api",
	changelogPath: "changelog",
};
