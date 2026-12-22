import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { Ecto } from "ecto";
import { Hashery } from "hashery";
import { Writr, type WritrOptions } from "writr";
import {
	createAIModel,
	enrichChangelogEntries,
	enrichDocuments,
	enrichReadme,
	loadAIMetadataCache,
	saveAIMetadataCache,
} from "./builder-ai.js";
import {
	renderApiContent as _renderApiContent,
	renderAllApiPages,
	renderApiHomePage,
	renderApiPage,
} from "./builder-api.js";
import {
	ensureCacheInGitignore,
	hasAssetsChanged,
	hashFile,
	hashOptions,
	hashSourceFiles,
	hashTemplateDirectory,
	loadBuildManifest,
	recordsEqual,
	saveBuildManifest,
} from "./builder-cache.js";
import {
	convertReleaseToChangelogEntry as _convertReleaseToChangelogEntry,
	generateChangelogPreview as _generateChangelogPreview,
	getChangelogEntries as _getChangelogEntries,
	getReleasesAsChangelogEntries as _getReleasesAsChangelogEntries,
	renderChangelogEntryPages,
	renderChangelogFeedJson,
	renderChangelogLatestFeedJson,
	renderChangelogPage,
} from "./builder-changelog.js";
import {
	generateSidebarItems as _generateSidebarItems,
	getDocuments as _getDocuments,
	getSections as _getSections,
	mergeSectionWithOptions as _mergeSectionWithOptions,
	toDocsRelativePath,
} from "./builder-documents.js";
import {
	type DoculaAssetGroup,
	listAssets,
	mergeTemplateOverrides,
} from "./builder-files.js";
import { renderLlmsFiles } from "./builder-llm.js";
import {
	type DoculaOutputFile,
	toOutputPath,
	writeOutputFiles,
} from "./builder-output.js";
import { renderSearchIndex } from "./builder-search.js";
import {
	resolveJsonLd as _resolveJsonLd,
	resolveOpenGraphData as _resolveOpenGraphData,
	renderFeedPage,
	renderRobotsPage,
	renderSiteMapPage,
} from "./builder-seo.js";
import {
	assertSafeOutputRoot,
	buildGtmEnvironmentParams,
	buildUrlPath,
	hasUnsafePathSegment,
	isConfinedRegularFile,
	isRemoteUrl,
} from "./builder-utils.js";
import { DoculaConsole } from "./console.js";
import {
	Github,
	type GithubCacheConfig,
	type GithubData,
	type GithubOptions,
} from "./github.js";
import { DoculaOptions } from "./options.js";
import type { DoculaSiteFiles } from "./site-files.js";
import {
	findFaviconFile,
	findSwaggerFiles,
	loadOpenApiSpecFile,
	loadSiteFiles,
} from "./site-loader.js";
import { resolveTemplatePath } from "./template-resolver.js";
import type {
	BuildManifest,
	DoculaChangelogEntry,
	DoculaData,
	DoculaDocument,
	DoculaOpenApiSpecEntry,
	DoculaSection,
	DoculaTemplates,
} from "./types.js";

// Re-export all types for backward compatibility
export type {
	BuildManifest,
	DoculaChangelogEntry,
	DoculaData,
	DoculaDocument,
	DoculaSection,
	DoculaTemplates,
} from "./types.js";

const writrOptions: WritrOptions = {
	throwOnEmitError: false,
	throwOnEmptyListeners: false,
};

export type DoculaBuilderOptions = {
	console?: DoculaConsole;
} & DoculaOptions;

/**
 * The result of a build: the site data, and each file of the site in the
 * sequence that the build writes them.
 */
export type DoculaBuild = {
	data: DoculaData;
	files: DoculaOutputFile[];
};

/**
 * The result of the load step.
 */
type DoculaSite = {
	data: DoculaData;
	assets: DoculaAssetGroup[];
	manifest: BuildManifest;
};

export class DoculaBuilder {
	private readonly _options: DoculaOptions = new DoculaOptions();
	private readonly _ecto: Ecto;
	private readonly _console: DoculaConsole;
	private readonly _hash = new Hashery();
	public onReleaseChangelog?: (
		entries: DoculaChangelogEntry[],
		console: DoculaConsole,
	) => Promise<DoculaChangelogEntry[]> | DoculaChangelogEntry[];
	public onAutoReadme?: (
		content: string,
		sourcePath: string,
		console: DoculaConsole,
	) => Promise<string> | string;

	public get console(): DoculaConsole {
		return this._console;
	}

	// biome-ignore lint/suspicious/noExplicitAny: need to fix
	constructor(options?: DoculaBuilderOptions, engineOptions?: any) {
		if (options) {
			this._options = options;
		}

		if (options?.console) {
			this._console = options?.console;
		} else {
			this._console = new DoculaConsole();
			if (options?.quiet) {
				this._console.quiet = true;
			}
		}

		this._ecto = new Ecto(engineOptions);
	}

	public get options(): DoculaOptions {
		return this._options;
	}

	/**
	 * Load the site, render it, and write it to the output directory. The
	 * result is `undefined` when nothing changed after the last build.
	 */
	public async build(): Promise<DoculaBuild | undefined> {
		const startTime = Date.now();

		// Validate the options
		this.validateOptions(this.options);
		assertSafeOutputRoot(this.options.sitePath, this.options.output);

		const site = await this.load();
		if (!site) {
			this._console.success("No changes detected, skipping build");
			return undefined;
		}

		const build = await this.render(site);
		await this.write(site, build);

		const executionTime = Date.now() - startTime;
		this._console.success(`Build completed in ${executionTime}ms`);
		return build;
	}

	/**
	 * Read all that the render step needs: the site folder, the template folder
	 * and the GitHub data. This step also makes the site folder and writes the
	 * cache of the site. The result is `undefined` when nothing changed after
	 * the last build.
	 */
	private async load(): Promise<DoculaSite | undefined> {
		// Resolve the template path from options and apply any local overrides
		const resolvedTemplatePath = mergeTemplateOverrides(
			this._options,
			this._console,
			resolveTemplatePath(this.options.templatePath, this.options.template),
			this.options.sitePath,
			this.options.template,
		);

		// Load previous build manifest and compute current hashes
		const previousManifest = loadBuildManifest(this.options.sitePath);
		const currentConfigHash = hashOptions(this._hash, this._options);
		const currentTemplateHash = hashTemplateDirectory(
			this._hash,
			resolvedTemplatePath,
		);

		// If config changed, discard manifest (force full rebuild)
		const validManifest =
			previousManifest?.configHash === currentConfigHash
				? previousManifest
				: undefined;

		// Hash all source files for change detection (keys are relative to the dir)
		const currentDocHashes = hashSourceFiles(
			this._hash,
			`${this.options.sitePath}/docs`,
		);
		const currentChangelogHashes = hashSourceFiles(
			this._hash,
			`${this.options.sitePath}/changelog`,
		);
		const currentAssetHashes: Record<string, string> = {};

		// Check if anything changed at all (full build skip for watch mode)
		// Only skip if the output directory exists (otherwise we need a full build)
		if (
			validManifest &&
			fs.existsSync(this.options.output) &&
			validManifest.templateHash === currentTemplateHash &&
			recordsEqual(validManifest.docs, currentDocHashes) &&
			recordsEqual(validManifest.changelog, currentChangelogHashes)
		) {
			// Check assets too
			const assetsChanged = hasAssetsChanged(
				this._hash,
				this.options.sitePath,
				validManifest.assets,
				this.options.autoReadme,
			);
			if (!assetsChanged) {
				return undefined;
			}
		}

		// Ensure sitePath exists before any operations that depend on it
		await fs.promises.mkdir(this.options.sitePath, { recursive: true });
		this.warnSkippedSymbolicLinks();

		// Resolve project root README.md for the home page when not already
		// present in the site path. The README is rendered in place without
		// being copied into sitePath.
		const autoReadmeResult = await this.autoReadme();

		// Read the text files of the site one time
		const siteFiles = loadSiteFiles(this.options.sitePath);
		const siteReadmeContent = siteFiles.get("README.md")?.content;
		const siteReadmeExists = siteReadmeContent !== undefined;

		// Set the site options
		const doculaData: DoculaData = {
			siteUrl: this.options.siteUrl,
			siteTitle: this.options.siteTitle,
			siteDescription: this.options.siteDescription,
			sitePath: this.options.sitePath,
			templatePath: resolvedTemplatePath,
			output: this.options.output,
			githubPath: this.options.githubPath,
			sections: this.options.sections,
			hasReadme: siteReadmeExists || autoReadmeResult !== undefined,
			hasRobotsTxt: siteFiles.has("robots.txt"),
			readmeContent: autoReadmeResult?.content,
			siteReadmeContent,
			announcementContent: siteFiles.get("announcement.md")?.content,
			themeMode: this.options.themeMode,
			cookieAuth: this.options.cookieAuth,
			headerLinks: this.options.headerLinks,
			googleTagManager: this.options.googleTagManager,
			isGtag: this.options.googleTagManager?.startsWith("G-") ?? false,
			googleTagManagerParams: buildGtmEnvironmentParams(
				this.options.googleTagManagerAuth,
				this.options.googleTagManagerEnv,
			),
			enableLlmsTxt: this.options.enableLlmsTxt,
			llmsTxtOverride: siteFiles.get("llms.txt")?.content,
			llmsFullTxtOverride: siteFiles.get("llms-full.txt")?.content,
			homeUrl: this.options.homeUrl,
			baseUrl: this.options.baseUrl,
			docsPath: this.options.docsPath,
			apiPath: this.options.apiPath,
			changelogPath: this.options.changelogPath,
			docsUrl: buildUrlPath(this.options.baseUrl, this.options.docsPath),
			apiUrl: buildUrlPath(this.options.baseUrl, this.options.apiPath),
			changelogUrl: buildUrlPath(
				this.options.baseUrl,
				this.options.changelogPath,
			),
			editPageUrl: this.options.editPageUrl,
			openGraph: this.options.openGraph,
		};

		// Resolve the favicon. Prefer a user-supplied favicon.ico, falling
		// back to logo.svg or logo.png so sites without a favicon still get
		// one auto-generated from their logo.
		const resolvedFavicon = findFaviconFile(this.options.sitePath);
		if (resolvedFavicon) {
			doculaData.faviconUrl = buildUrlPath(
				this.options.baseUrl,
				resolvedFavicon,
			);
		}

		// Track README.md in asset hashes for change detection. Prefer the
		// site README when it exists; otherwise track the root README that
		// autoReadme resolved so edits to it still invalidate the cache.
		if (siteReadmeExists) {
			currentAssetHashes["README.md"] = hashFile(
				this._hash,
				path.join(this.options.sitePath, "README.md"),
			);
		} else if (autoReadmeResult) {
			currentAssetHashes.__autoReadme = hashFile(
				this._hash,
				autoReadmeResult.sourcePath,
			);
		}

		doculaData.openApiSpecs = this.loadOpenApiSpecs();

		// Get data from github
		if (this.options.githubPath) {
			doculaData.github = await this.getGithubData(this.options.githubPath);
		}
		doculaData.documents = this.getDocuments(siteFiles, doculaData);
		// Get the sections
		doculaData.sections = this.getSections(siteFiles, this.options);

		doculaData.hasDocuments = doculaData.documents?.length > 0;
		doculaData.hasFeed = doculaData.hasDocuments;

		// Get file-based changelog entries
		const fileChangelogEntries = this.getChangelogEntries(siteFiles);

		// Check if a changelog template exists
		const hasChangelogTemplate =
			(await this.getTemplateFile(resolvedTemplatePath, "changelog")) !==
			undefined;

		// Merge release-based changelog entries if enabled
		let allChangelogEntries = [...fileChangelogEntries];
		if (
			this._options.enableReleaseChangelog &&
			hasChangelogTemplate &&
			doculaData.github?.releases &&
			Array.isArray(doculaData.github.releases) &&
			doculaData.github.releases.length > 0
		) {
			let releaseEntries = this.getReleasesAsChangelogEntries(
				// biome-ignore lint/suspicious/noExplicitAny: GitHub release objects
				doculaData.github.releases as any[],
			);

			if (this.onReleaseChangelog) {
				try {
					releaseEntries = await this.onReleaseChangelog(
						releaseEntries,
						this._console,
					);
				} catch (error) {
					this._console.error(
						`onReleaseChangelog error: ${(error as Error).message}`,
					);
				}
			}

			allChangelogEntries = [...allChangelogEntries, ...releaseEntries];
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

		doculaData.changelogEntries = allChangelogEntries;
		doculaData.hasChangelog =
			allChangelogEntries.length > 0 && hasChangelogTemplate;

		// Search is available when enabled and there is indexable content
		// (documentation pages and/or changelog entries).
		doculaData.enableSearch = Boolean(
			this.options.enableSearch &&
				(doculaData.hasDocuments || doculaData.hasChangelog),
		);

		// AI metadata enrichment for OG/meta tags
		/* v8 ignore next 40 -- @preserve */
		if (this._options.ai) {
			const aiModel = await createAIModel(this._options.ai);
			if (aiModel) {
				this._console.step("Enriching metadata with AI...");
				const aiCache = loadAIMetadataCache(this._options.sitePath);
				doculaData.documents = await enrichDocuments(
					doculaData.documents,
					aiModel,
					this._hash,
					this._console,
					aiCache,
				);
				doculaData.changelogEntries = await enrichChangelogEntries(
					doculaData.changelogEntries,
					aiModel,
					this._hash,
					this._console,
					aiCache,
				);
				if (doculaData.hasReadme && !doculaData.hasDocuments) {
					const readmeForEnrichment =
						doculaData.readmeContent ?? doculaData.siteReadmeContent;
					doculaData.readmeMetadata = await enrichReadme(
						readmeForEnrichment,
						aiModel,
						this._hash,
						this._console,
						aiCache,
					);
				}

				saveAIMetadataCache(this._options.sitePath, aiCache);
			}
		}

		// Get the templates to use
		doculaData.templates = await this.getTemplates(
			resolvedTemplatePath,
			doculaData.hasDocuments,
			doculaData.hasChangelog,
		);
		doculaData.hasApi = Boolean(
			doculaData.openApiSpecs &&
				doculaData.openApiSpecs.length > 0 &&
				doculaData.templates?.api,
		);

		// Set lastModified for pages without a specific source file (home, changelog listing, API)
		doculaData.lastModified = new Date().toISOString().split("T")[0];

		const assets = listAssets(
			this._hash,
			this._options,
			doculaData,
			validManifest?.assets ?? {},
			currentAssetHashes,
		);

		return {
			data: doculaData,
			assets,
			manifest: {
				version: 1,
				configHash: currentConfigHash,
				templateHash: currentTemplateHash,
				docs: currentDocHashes,
				changelog: currentChangelogHashes,
				assets: currentAssetHashes,
			},
		};
	}

	/**
	 * Give the OpenAPI specs of the site, sorted by `order`. Each spec with a
	 * local file has the text of the file.
	 */
	private loadOpenApiSpecs(): DoculaOpenApiSpecEntry[] {
		const { apiPath, baseUrl, openApiUrl, sitePath } = this.options;
		let specs: DoculaOpenApiSpecEntry[];
		if (Array.isArray(openApiUrl)) {
			specs = openApiUrl.map((spec) => ({
				name: spec.name,
				url: isRemoteUrl(spec.url) ? spec.url : buildUrlPath(apiPath, spec.url),
				...(typeof spec.order === "number" && { order: spec.order }),
			}));
		} else if (typeof openApiUrl === "string") {
			specs = [{ name: "API Reference", url: openApiUrl }];
		} else {
			// Detect api/swagger.json and api/*/swagger.json
			specs = findSwaggerFiles(sitePath).map((file) => {
				const folders = file.split("/").slice(1, -1);
				return {
					name:
						folders[0]
							?.replace(/[-_]/g, " ")
							.replace(/\b\w/g, (c) => c.toUpperCase()) ?? "API Reference",
					url: buildUrlPath(baseUrl, apiPath, ...folders, "swagger.json"),
				};
			});
		}

		// Sort specs by order (ascending, undefined last)
		specs.sort(
			(a, b) =>
				(a.order ?? Number.MAX_SAFE_INTEGER) -
				(b.order ?? Number.MAX_SAFE_INTEGER),
		);

		for (const spec of specs) {
			const file = loadOpenApiSpecFile(sitePath, spec.url);
			if (file) {
				spec.file = file;
			}
		}

		return specs;
	}

	/**
	 * Render each page and each feed, and put the assets in the list of files.
	 * This step does not write to the disk.
	 */
	private async render(site: DoculaSite): Promise<DoculaBuild> {
		const { data } = site;
		const files: DoculaOutputFile[] = [];

		// Build the home page (index.html) based on content detection
		this._console.step("Building pages...");
		if (data.hasReadme) {
			files.push(...(await this.renderIndexPage(data)));
			this._console.fileBuilt("index.html");
		} else if (data.hasDocuments) {
			files.push(...(await this.renderDocsHomePage(data)));
			this._console.fileBuilt("index.html");
		} else if (data.hasApi) {
			files.push(...(await renderApiHomePage(this._ecto, data)));
			this._console.fileBuilt("index.html");
		} else {
			this._console.error(
				"No content found for the home page. " +
					"Add a README.md, docs/ folder, or api/swagger.json to your site directory.",
			);
		}

		// Build the sitemap (/sitemap.xml)
		files.push(...renderSiteMapPage(data, this._options));
		this._console.fileBuilt("sitemap.xml");

		// Build the robots.txt (/robots.txt)
		files.push(...renderRobotsPage(data));
		this._console.fileBuilt("robots.txt");

		// Build the RSS feed (/feed.xml)
		if (data.hasDocuments) {
			files.push(...renderFeedPage(data));
			this._console.fileBuilt("feed.xml");
		}

		// Build the changelog JSON feeds (/changelog.json and /changelog-latest.json)
		// Require the changelog-entry template so feed URLs don't point to pages that were never built.
		if (data.hasChangelog && data.templates?.changelogEntry) {
			files.push(...renderChangelogFeedJson(data));
			this._console.fileBuilt("changelog.json");
			files.push(...renderChangelogLatestFeedJson(data, this._options));
			this._console.fileBuilt("changelog-latest.json");
		}

		if (data.hasDocuments) {
			this._console.step("Building documentation pages...");
			files.push(...(await this.renderDocsPages(data)));
			/* v8 ignore next 3 -- @preserve */
			for (const document of data.documents ?? []) {
				this._console.fileBuilt(document.urlPath);
			}
		}

		// Build the API documentation page
		if (data.hasApi) {
			this._console.step("Building API page...");
			files.push(...(await renderAllApiPages(this._ecto, data)));
			this._console.fileBuilt(`${this.options.apiPath}/index.html`);
		}

		// Build changelog pages (/changelog/index.html and /changelog/{slug}/index.html)
		if (data.hasChangelog) {
			this._console.step("Building changelog...");
			files.push(
				...(await renderChangelogPage(this._ecto, this._options, data)),
			);
			this._console.fileBuilt(`${this.options.changelogPath}/index.html`);
			files.push(...(await renderChangelogEntryPages(this._ecto, data)));
			/* v8 ignore next 3 -- @preserve */
			for (const entry of data.changelogEntries ?? []) {
				this._console.fileBuilt(
					`${this.options.changelogPath}/${entry.slug}/index.html`,
				);
			}
		}

		// The assets come before the LLM files and the search index, so an asset
		// cannot replace those files
		files.push(...site.assets.flatMap((group) => group.files));

		// Build the LLM index/content files
		/* v8 ignore next 3 -- @preserve */
		if (this.options.enableLlmsTxt) {
			this._console.step("Building LLM files...");
		}

		files.push(...(await renderLlmsFiles(this._options, this._console, data)));

		// Build the search index (search-index.json) consumed by the client UI
		files.push(...renderSearchIndex(this._console, data));

		return { data, files };
	}

	/**
	 * Write the files to the output directory. Then save the build manifest for
	 * differential builds.
	 */
	private async write(site: DoculaSite, build: DoculaBuild): Promise<void> {
		this._console.step("Copying assets...");
		const written = await writeOutputFiles(build.data, build.files);

		for (const group of site.assets) {
			if (group.step) {
				this._console.step(group.step);
			}

			if (group.reportFiles) {
				for (const file of group.files.filter((item) => written.has(item))) {
					this._console.fileCopied(file.path);
				}
			}

			if (group.reportFolder) {
				this._console.fileCopied(group.reportFolder);
			}
		}

		ensureCacheInGitignore(this._options, this._console, this.options.sitePath);
		saveBuildManifest(this.options.sitePath, site.manifest);
	}

	private warnSkippedSymbolicLinks(): void {
		const sitePath = this.options.sitePath;
		const namedPaths = [
			"README.md",
			"announcement.md",
			"favicon.ico",
			"logo.svg",
			"logo.png",
			"logo_horizontal.png",
			"variables.css",
			"robots.txt",
			"llms.txt",
			"llms-full.txt",
			"docs",
			"changelog",
			"templates",
			".cache",
			".gitignore",
			path.join("api", "swagger.json"),
			"public",
		];

		for (const name of namedPaths) {
			this.warnIfSymbolicLink(path.join(sitePath, name));
		}

		this.warnSymbolicLinksInTree(path.join(sitePath, "docs"));
		this.warnSymbolicLinksInTree(path.join(sitePath, "changelog"));
	}

	private warnIfSymbolicLink(filePath: string): void {
		try {
			if (fs.lstatSync(filePath).isSymbolicLink()) {
				this._console.warn(`Skip the symbolic link at ${filePath}`);
			}
		} catch {
			// A missing path needs no warning.
		}
	}

	private warnSymbolicLinksInTree(dirPath: string): void {
		let entries: fs.Dirent[];
		try {
			if (fs.lstatSync(dirPath).isSymbolicLink()) {
				return;
			}
			entries = fs.readdirSync(dirPath, { withFileTypes: true });
		} catch {
			return;
		}

		for (const entry of entries) {
			const entryPath = path.join(dirPath, entry.name);
			if (entry.isSymbolicLink()) {
				this._console.warn(`Skip the symbolic link at ${entryPath}`);
				continue;
			}

			if (entry.isDirectory()) {
				this.warnSymbolicLinksInTree(entryPath);
			}
		}
	}

	public validateOptions(options: DoculaOptions): void {
		if (options.githubPath && !options.githubPath.includes("/")) {
			throw new Error("githubPath must be in 'owner/repo' format");
		}

		if (options.siteDescription.length < 3) {
			throw new Error("No site description options provided");
		}

		if (!options.siteTitle) {
			throw new Error("No site title options provided");
		}

		if (!options.siteUrl) {
			throw new Error("No site url options provided");
		}

		for (const [name, value] of [
			["docsPath", options.docsPath],
			["apiPath", options.apiPath],
			["changelogPath", options.changelogPath],
		] as const) {
			if (hasUnsafePathSegment(value)) {
				throw new Error(`${name} must not contain a .. path segment`);
			}
		}
	}

	public async autoReadme(): Promise<
		{ sourcePath: string; content: string } | undefined
	> {
		if (!this._options.autoReadme) {
			return undefined;
		}

		const siteReadmePath = path.join(this._options.sitePath, "README.md");
		if (isConfinedRegularFile(siteReadmePath, this._options.sitePath)) {
			return undefined;
		}

		const cwdDir = process.cwd();
		const cwdReadmePath = path.join(cwdDir, "README.md");
		if (!fs.existsSync(cwdReadmePath)) {
			return undefined;
		}

		let readmeContent = await fs.promises.readFile(cwdReadmePath, "utf8");

		// Check if README already has a title (# heading on the first non-empty line)
		/* v8 ignore next -- split() always yields at least one element; ?? is defensive -- @preserve */
		const firstLine = readmeContent.trimStart().split("\n")[0] ?? "";
		const hasTitle = /^#\s+/.test(firstLine);

		if (!hasTitle) {
			const packageJsonPath = path.join(cwdDir, "package.json");
			if (fs.existsSync(packageJsonPath)) {
				try {
					const packageJson = JSON.parse(
						await fs.promises.readFile(packageJsonPath, "utf8"),
					) as { name?: string };
					if (packageJson.name && typeof packageJson.name === "string") {
						readmeContent = `# ${packageJson.name}\n\n${readmeContent}`;
					}
				} catch {
					// Ignore JSON parse errors
				}
			}
		}

		let content = readmeContent;
		if (this.onAutoReadme) {
			try {
				content = await this.onAutoReadme(
					content,
					cwdReadmePath,
					this._console,
				);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				this._console.error(`onAutoReadme error: ${message}`);
			}
		}

		return { sourcePath: cwdReadmePath, content };
	}

	public async getGithubData(githubPath: string): Promise<GithubData> {
		const paths = githubPath.split("/");
		const options: GithubOptions = {
			author: paths[0],
			repo: paths[1],
		};
		let cacheConfig: GithubCacheConfig | undefined;
		/* v8 ignore next 5 -- @preserve */
		if (this._options.cache.github.ttl > 0) {
			cacheConfig = {
				cachePath: path.join(this._options.sitePath, ".cache"),
				ttl: this._options.cache.github.ttl,
			};
		}

		const github = new Github(options, cacheConfig);
		return github.getData();
	}

	public async getTemplates(
		templatePath: string,
		hasDocuments: boolean,
		hasChangelog = false,
	): Promise<DoculaTemplates> {
		const templates: DoculaTemplates = {
			home: "",
		};

		if (fs.existsSync(templatePath)) {
			const home = await this.getTemplateFile(templatePath, "home");
			/* v8 ignore next -- @preserve */
			if (home) {
				templates.home = home;
			}

			const documentPage = hasDocuments
				? await this.getTemplateFile(templatePath, "docs")
				: undefined;

			if (documentPage) {
				templates.docPage = documentPage;
			}

			const apiPage = await this.getTemplateFile(templatePath, "api");

			if (apiPage) {
				templates.api = apiPage;
			}

			const changelogPage = hasChangelog
				? await this.getTemplateFile(templatePath, "changelog")
				: undefined;

			if (changelogPage) {
				templates.changelog = changelogPage;
			}

			const changelogEntryPage = hasChangelog
				? await this.getTemplateFile(templatePath, "changelog-entry")
				: undefined;

			if (changelogEntryPage) {
				templates.changelogEntry = changelogEntryPage;
			}
		} else {
			throw new Error(`No template path found at ${templatePath}`);
		}

		return templates;
	}

	public async getTemplateFile(
		path: string,
		name: string,
	): Promise<string | undefined> {
		let result: string | undefined;
		const files = await fs.promises.readdir(path);
		for (const file of files) {
			const fileName = file.split(".");
			if (fileName[0].toString().toLowerCase() === name.toLowerCase()) {
				result = file.toString();
				break;
			}
		}

		return result;
	}

	public async buildRobotsPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, renderRobotsPage(data));
	}

	public async buildSiteMapPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, renderSiteMapPage(data, this._options));
	}

	public async buildFeedPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, renderFeedPage(data));
	}

	public async buildChangelogFeedJson(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, renderChangelogFeedJson(data));
	}

	public async buildChangelogLatestFeedJson(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			renderChangelogLatestFeedJson(data, this._options),
		);
	}

	public async buildLlmsFiles(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderLlmsFiles(this._options, this._console, data),
		);
	}

	public async buildSearchIndex(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, renderSearchIndex(this._console, data));
	}

	public resolveOpenGraphData(
		data: DoculaData,
		pageUrl: string,
		pageData?: Partial<DoculaDocument> & {
			previewImage?: string;
			preview?: string;
		},
	): Record<string, string | undefined> {
		return _resolveOpenGraphData(data, pageUrl, pageData);
	}

	public resolveJsonLd(
		pageType: "home" | "docs" | "api" | "changelog" | "changelog-entry",
		data: DoculaData,
		pageUrl: string,
		pageData?: Partial<DoculaDocument> & {
			date?: string;
			preview?: string;
			previewImage?: string;
		},
	): string {
		return _resolveJsonLd(pageType, data, pageUrl, pageData);
	}

	public async buildIndexPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, await this.renderIndexPage(data));
	}

	private async renderIndexPage(data: DoculaData): Promise<DoculaOutputFile[]> {
		if (data.templates) {
			const indexTemplate = `${data.templatePath}/${data.templates.home}`;

			let content: string | undefined;

			if (!data.hasDocuments) {
				content = await this.buildReadmeSection(data);
			}

			const announcement = await this.buildAnnouncementSection(data);

			const readmeMeta = data.readmeMetadata;
			const indexContent = await this._ecto.renderFromFile(
				indexTemplate,
				{
					...data,
					content,
					announcement,
					description: readmeMeta?.description ?? data.siteDescription,
					keywords: readmeMeta?.keywords,
					...this.resolveOpenGraphData(data, "/", readmeMeta),
					jsonLd: this.resolveJsonLd("home", data, "/"),
				},
				data.templatePath,
			);
			return [{ path: "index.html", content: indexContent }];
		}

		throw new Error("No templates found");
	}

	public async buildDocsHomePage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, await this.renderDocsHomePage(data));
	}

	private async renderDocsHomePage(
		data: DoculaData,
	): Promise<DoculaOutputFile[]> {
		if (!data.templates?.docPage) {
			throw new Error("No docPage template found for docs home page");
		}

		if (!data.documents?.length) {
			throw new Error("No documents found for docs home page");
		}

		const documentsTemplate = `${data.templatePath}/${data.templates.docPage}`;
		const firstDocument = data.documents[0];

		if (!data.sidebarItems) {
			data.sidebarItems = this.generateSidebarItems(data);
		}

		let editPageDocUrl: string | undefined;
		if (data.editPageUrl) {
			editPageDocUrl = `${data.editPageUrl}/${toDocsRelativePath(firstDocument.documentPath)}`;
		}

		const documentContent = await this._ecto.renderFromFile(
			documentsTemplate,
			{
				...data,
				...firstDocument,
				editPageDocUrl,
				...this.resolveOpenGraphData(data, "/", firstDocument),
				jsonLd: this.resolveJsonLd("docs", data, "/", firstDocument),
			},
			data.templatePath,
		);
		return [{ path: "index.html", content: documentContent }];
	}

	public async buildReadmeSection(data: DoculaData): Promise<string> {
		let htmlReadme = "";
		if (data.readmeContent !== undefined) {
			// Strip leading h1 heading so the rendered single-page does not
			// duplicate the site title already present in the <title> tag.
			const content = data.readmeContent.replace(/^\s*#\s+[^\r\n]*[\r\n]*/, "");
			htmlReadme = await new Writr(content, writrOptions).render();
		} else if (data.siteReadmeContent !== undefined) {
			htmlReadme = await new Writr(
				data.siteReadmeContent,
				writrOptions,
			).render();
		}

		return htmlReadme;
	}

	public async buildAnnouncementSection(
		data: DoculaData,
	): Promise<string | undefined> {
		if (data.announcementContent !== undefined) {
			return new Writr(data.announcementContent, writrOptions).render();
		}

		return undefined;
	}

	public async buildDocsPages(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, await this.renderDocsPages(data));
	}

	private async renderDocsPages(data: DoculaData): Promise<DoculaOutputFile[]> {
		if (data.templates && data.documents?.length) {
			const documentsTemplate = `${data.templatePath}/${data.templates.docPage}`;
			data.sidebarItems = this.generateSidebarItems(data);

			const promises = data.documents.map(
				async (document): Promise<DoculaOutputFile> => {
					let editPageDocUrl: string | undefined;
					if (data.editPageUrl) {
						editPageDocUrl = `${data.editPageUrl}/${toDocsRelativePath(document.documentPath)}`;
					}

					const docPageUrl = document.urlPath.replace(/\/index\.html$/, "/");
					const documentContent = await this._ecto.renderFromFile(
						documentsTemplate,
						{
							...data,
							...document,
							editPageDocUrl,
							...this.resolveOpenGraphData(data, docPageUrl, document),
							jsonLd: this.resolveJsonLd("docs", data, docPageUrl, document),
						},
						data.templatePath,
					);
					return {
						path: toOutputPath(document.urlPath),
						content: documentContent,
					};
				},
			);
			return Promise.all(promises);
		}

		throw new Error("No templates found");
	}

	public async renderApiContent(data: DoculaData): Promise<string> {
		return _renderApiContent(this._ecto, data);
	}

	public async buildApiPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, await renderApiPage(this._ecto, data));
	}

	public async buildApiHomePage(data: DoculaData): Promise<void> {
		await writeOutputFiles(data, await renderApiHomePage(this._ecto, data));
	}

	public getChangelogEntries(files: DoculaSiteFiles): DoculaChangelogEntry[] {
		return _getChangelogEntries(files, this._options);
	}

	public generateChangelogPreview(
		markdown: string,
		maxLength = 500,
		mdx = false,
	): string {
		return _generateChangelogPreview(markdown, maxLength, mdx);
	}

	public convertReleaseToChangelogEntry(
		// biome-ignore lint/suspicious/noExplicitAny: GitHub release object
		release: Record<string, any>,
	): DoculaChangelogEntry {
		return _convertReleaseToChangelogEntry(release, this._options);
	}

	public getReleasesAsChangelogEntries(
		// biome-ignore lint/suspicious/noExplicitAny: GitHub release objects
		releases: any[],
	): DoculaChangelogEntry[] {
		return _getReleasesAsChangelogEntries(releases, this._options);
	}

	public async buildChangelogPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderChangelogPage(this._ecto, this._options, data),
		);
	}

	public async buildChangelogEntryPages(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderChangelogEntryPages(this._ecto, data),
		);
	}

	public generateSidebarItems(data: DoculaData): DoculaSection[] {
		return _generateSidebarItems(data);
	}

	public getDocuments(
		files: DoculaSiteFiles,
		doculaData: DoculaData,
	): DoculaDocument[] {
		return _getDocuments(files, doculaData, this._options);
	}

	public getSections(
		files: DoculaSiteFiles,
		doculaOptions: DoculaOptions,
	): DoculaSection[] {
		return _getSections(files, doculaOptions);
	}

	public mergeSectionWithOptions(
		section: DoculaSection,
		options: DoculaOptions,
	): DoculaSection {
		return _mergeSectionWithOptions(section, options);
	}
}
