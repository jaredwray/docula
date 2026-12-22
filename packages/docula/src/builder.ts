import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { Hashery } from "hashery";
import { parseOpenApiSpec } from "./api-parser.js";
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
} from "./builder-documents.js";
import {
	type DoculaAssetGroup,
	listAssets,
	mergeTemplateOverrides,
} from "./builder-files.js";
import { renderLlmsFiles } from "./builder-llm.js";
import { writeOutputFiles } from "./builder-output.js";
import {
	renderAnnouncementSection,
	renderDocsHomePage,
	renderDocsPages,
	renderIndexPage,
	renderReadmeSection,
} from "./builder-pages.js";
import { renderSearchIndex } from "./builder-search.js";
import {
	resolveJsonLd as _resolveJsonLd,
	resolveOpenGraphData as _resolveOpenGraphData,
	renderFeedPage,
	renderRobotsPage,
	renderSiteMapPage,
} from "./builder-seo.js";
import {
	buildUrlPath,
	hasUnsafePathSegment,
	isRemoteUrl,
} from "./builder-utils.js";
import { DoculaConsole } from "./console.js";
import {
	Github,
	type GithubCacheConfig,
	type GithubOptions,
} from "./github.js";
import { DoculaOptions } from "./options.js";
import { assertSafeOutputRoot, isConfinedRegularFile } from "./path-checks.js";
import { safeFetch } from "./safe-fetch.js";
import { createSiteData } from "./site-data.js";
import type { DoculaSiteFiles } from "./site-files.js";
import {
	findFaviconFile,
	findSwaggerFiles,
	loadOpenApiSpecFile,
	loadSiteFiles,
} from "./site-loader.js";
import { renderSite } from "./site-render.js";
import {
	createTemplateRenderer,
	type DoculaRenderTemplate,
} from "./template-engine.js";
import {
	type DoculaTemplateFiles,
	findTemplateFile,
	selectTemplates,
} from "./template-files.js";
import { loadTemplateFiles } from "./template-loader.js";
import { resolveTemplatePath } from "./template-resolver.js";
import type {
	BuildManifest,
	DoculaChangelogEntry,
	DoculaData,
	DoculaDocument,
	DoculaOpenApiSpecEntry,
	DoculaOutputFile,
	DoculaSection,
	DoculaTemplates,
	GithubData,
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
	templates: DoculaTemplateFiles;
	assets: DoculaAssetGroup[];
	manifest: BuildManifest;
};

export class DoculaBuilder {
	private readonly _options: DoculaOptions = new DoculaOptions();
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

	// The template engine has no options. Only tests give the second value.
	constructor(options?: DoculaBuilderOptions, _engineOptions?: unknown) {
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

		const files = await renderSite({
			data: site.data,
			options: this.options,
			templates: site.templates,
			assets: site.assets.flatMap((group) => group.files),
			logger: this._console,
		});
		const build = { data: site.data, files };
		await this.write(site, build);

		const executionTime = Date.now() - startTime;
		this._console.success(`Build completed in ${executionTime}ms`);
		return build;
	}

	/**
	 * Read all that the render step needs: the site folder, the template folder,
	 * the GitHub data and the remote OpenAPI specs. This step also makes the
	 * site folder and writes the cache of the site. The result is `undefined`
	 * when nothing changed after the last build.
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

		// Read the text files of the site and of the template one time
		const siteFiles = loadSiteFiles(this.options.sitePath);
		const templates = loadTemplateFiles(resolvedTemplatePath);

		// Track README.md in asset hashes for change detection. Prefer the
		// site README when it exists; otherwise track the root README that
		// autoReadme resolved so edits to it still invalidate the cache.
		if (siteFiles.has("README.md")) {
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

		const openApiSpecs = this.loadOpenApiSpecs();
		const doculaData = await createSiteData({
			options: this.options,
			templatePath: resolvedTemplatePath,
			files: siteFiles,
			templates,
			readme: autoReadmeResult?.content,
			favicon: findFaviconFile(this.options.sitePath),
			openApiSpecs,
			github: this.options.githubPath
				? await this.getGithubData(this.options.githubPath)
				: undefined,
			onReleaseEntries: async (entries) => this.changeReleaseEntries(entries),
		});
		if (doculaData.hasApi) {
			await this.loadRemoteSpecs(openApiSpecs);
		}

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

		const assets = listAssets(
			this._hash,
			this._options,
			doculaData,
			validManifest?.assets ?? {},
			currentAssetHashes,
		);

		return {
			data: doculaData,
			templates,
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
	 * local file has the text of the file. The `url` of a local spec does not
	 * include `baseUrl`.
	 */
	private loadOpenApiSpecs(): DoculaOpenApiSpecEntry[] {
		const { apiPath, openApiUrl, sitePath } = this.options;
		let specs: DoculaOpenApiSpecEntry[];
		if (Array.isArray(openApiUrl)) {
			specs = openApiUrl.map((spec) => {
				const order = typeof spec.order === "number" && { order: spec.order };
				if (isRemoteUrl(spec.url)) {
					return { name: spec.name, url: spec.url, ...order };
				}

				// The file is in the `api` folder. A site can also have it in the
				// folder that `apiPath` names, and that folder has priority.
				const url = buildUrlPath(apiPath, spec.url);
				const file =
					loadOpenApiSpecFile(sitePath, url) ??
					loadOpenApiSpecFile(sitePath, `api/${spec.url}`);
				return { name: spec.name, url, file, ...order };
			});
		} else if (typeof openApiUrl === "string") {
			specs = [
				{
					name: "API Reference",
					url: openApiUrl,
					file: loadOpenApiSpecFile(sitePath, openApiUrl),
				},
			];
		} else {
			// Detect api/swagger.json and api/*/swagger.json
			specs = findSwaggerFiles(sitePath).map((source) => {
				const folders = source.split("/").slice(1, -1);
				return {
					name:
						folders[0]
							?.replace(/[-_]/g, " ")
							.replace(/\b\w/g, (c) => c.toUpperCase()) ?? "API Reference",
					url: buildUrlPath(apiPath, ...folders, "swagger.json"),
					file: loadOpenApiSpecFile(sitePath, source),
				};
			});
		}

		// Sort specs by order (ascending, undefined last)
		return specs.sort(
			(a, b) =>
				(a.order ?? Number.MAX_SAFE_INTEGER) -
				(b.order ?? Number.MAX_SAFE_INTEGER),
		);
	}

	/**
	 * Get the text of each remote spec. A page without the text of a spec shows
	 * no operations, so an error here does not stop the build.
	 */
	private async loadRemoteSpecs(
		specs: DoculaOpenApiSpecEntry[],
	): Promise<void> {
		for (const spec of specs) {
			if (!isRemoteUrl(spec.url)) {
				continue;
			}

			try {
				const response = await safeFetch(spec.url);
				const content = await response.text();
				parseOpenApiSpec(content);
				spec.remoteContent = content;
			} catch {
				// The page then shows no operations.
			}
		}
	}

	/**
	 * Call the `onReleaseChangelog` hook of the site configuration. If the hook
	 * fails, the entries do not change.
	 */
	private async changeReleaseEntries(
		entries: DoculaChangelogEntry[],
	): Promise<DoculaChangelogEntry[]> {
		if (this.onReleaseChangelog) {
			try {
				return await this.onReleaseChangelog(entries, this._console);
			} catch (error) {
				this._console.error(
					`onReleaseChangelog error: ${(error as Error).message}`,
				);
			}
		}

		return entries;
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
		return selectTemplates(
			loadTemplateFiles(templatePath),
			hasDocuments,
			hasChangelog,
		);
	}

	public async getTemplateFile(
		templatePath: string,
		name: string,
	): Promise<string | undefined> {
		return findTemplateFile(loadTemplateFiles(templatePath), name);
	}

	/**
	 * Give a function that renders the templates of `data.templatePath`. It
	 * reads the folder when the first page renders.
	 */
	private templateRenderer(data: DoculaData): DoculaRenderTemplate {
		let render: DoculaRenderTemplate | undefined;
		return async (name, templateData) => {
			render ??= createTemplateRenderer(loadTemplateFiles(data.templatePath));
			return render(name, templateData);
		};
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
		await writeOutputFiles(
			data,
			await renderIndexPage(this.templateRenderer(data), data),
		);
	}

	public async buildDocsHomePage(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderDocsHomePage(this.templateRenderer(data), data),
		);
	}

	public async buildReadmeSection(data: DoculaData): Promise<string> {
		return renderReadmeSection(data);
	}

	public async buildAnnouncementSection(
		data: DoculaData,
	): Promise<string | undefined> {
		return renderAnnouncementSection(data);
	}

	public async buildDocsPages(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderDocsPages(this.templateRenderer(data), data),
		);
	}

	public async renderApiContent(data: DoculaData): Promise<string> {
		return _renderApiContent(this.templateRenderer(data), data);
	}

	public async buildApiPage(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderApiPage(this.templateRenderer(data), data),
		);
	}

	public async buildApiHomePage(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderApiHomePage(this.templateRenderer(data), data),
		);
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
			await renderChangelogPage(
				this.templateRenderer(data),
				this._options,
				data,
			),
		);
	}

	public async buildChangelogEntryPages(data: DoculaData): Promise<void> {
		await writeOutputFiles(
			data,
			await renderChangelogEntryPages(this.templateRenderer(data), data),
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
