import fs from "node:fs";
import path from "node:path";
import { Hashery } from "hashery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder } from "../src/builder.js";
import {
	hasAssetsChanged,
	hashFile,
	hashSourceFiles,
	loadBuildManifest,
} from "../src/builder-cache.js";
import { getChangelogEntries } from "../src/builder-changelog.js";
import {
	type DoculaAssetGroup,
	listAssets,
	mergeTemplateOverrides,
} from "../src/builder-files.js";
import { writeOutputFiles } from "../src/builder-output.js";
import { DoculaConsole } from "../src/console.js";
import { DoculaOptions } from "../src/options.js";
import { hasUnsafePathSegment } from "../src/path-checks.js";
import { loadSiteFiles } from "../src/site-loader.js";
import {
	cleanupAfterEach,
	cloneFixture,
	makeTempDir,
	setupGithubMock,
} from "./test-helpers.js";

vi.mock("@cacheable/net");

const testHash = new Hashery();

function quietConsole(): DoculaConsole {
	const console = new DoculaConsole();
	console.quiet = true;
	return console;
}

function makeOptions(sitePath: string, output: string): DoculaOptions {
	const options = new DoculaOptions();
	options.sitePath = sitePath;
	options.output = output;
	options.quiet = true;
	options.templatePath = "test/fixtures/template-example/";
	return options;
}

function listOutputPaths(groups: DoculaAssetGroup[]): string[] {
	return groups.flatMap((group) => group.files).map((file) => file.path);
}

function collectFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) {
		return [];
	}

	const results: string[] = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...collectFiles(fullPath));
		} else {
			results.push(fullPath);
		}
	}

	return results;
}

function outputContains(output: string, marker: string): boolean {
	return collectFiles(output).some((file) =>
		fs.readFileSync(file, "utf8").includes(marker),
	);
}

function touchHashedSource(sitePath: string, file: string): void {
	const sourceByOutput: Record<string, string> = {
		"favicon.ico": "favicon.ico",
		"logo.svg": "logo.svg",
		"logo.png": "logo.png",
		"logo_horizontal.png": "logo_horizontal.png",
		[path.join("css", "variables.css")]: "variables.css",
	};
	const source = sourceByOutput[file];
	if (!source) {
		return;
	}

	const sourcePath = path.join(sitePath, source);
	fs.appendFileSync(sourcePath, "\n");
}

async function expectLinkedOutputRefused(
	builder: DoculaBuilder,
	_sitePath: string,
	output: string,
	file: string,
	touchSource: () => void,
): Promise<void> {
	const outside = makeTempDir(`output-file-table-${file.replaceAll("/", "-")}`);
	const outsideFile = path.join(outside, "target");
	const target = path.join(output, file);
	if (fs.existsSync(target)) {
		fs.unlinkSync(target);
	}
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.symlinkSync(outsideFile, target);
	touchSource();
	await expect(builder.build()).rejects.toThrow(
		"Output path leaves the output directory",
	);
	expect(fs.existsSync(outsideFile)).toBe(false);
	fs.unlinkSync(target);
}

describe("hasUnsafePathSegment", () => {
	it("allows empty values and plain subdirectory names", () => {
		expect(hasUnsafePathSegment("")).toBe(false);
		expect(hasUnsafePathSegment("docs")).toBe(false);
		expect(hasUnsafePathSegment("guides/v1")).toBe(false);
	});

	it("rejects a parent segment and allows a current-directory segment", () => {
		expect(hasUnsafePathSegment(".")).toBe(false);
		expect(hasUnsafePathSegment("..")).toBe(true);
		expect(hasUnsafePathSegment("docs/../escaped")).toBe(true);
		expect(hasUnsafePathSegment("docs/./nested")).toBe(false);
	});
});

describe("security path confinement", () => {
	afterEach(() => {
		cleanupAfterEach();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	it("does not copy changelog assets through a changelog root symbolic link", async () => {
		const sitePath = makeTempDir("changelog-root-site");
		const outside = makeTempDir("changelog-root-out");
		const output = makeTempDir("changelog-root-out-dir");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(path.join(outside, "note.txt"), "CHANGELOG_SYMLINK_LEAK");
		fs.symlinkSync(outside, path.join(sitePath, "changelog"));

		const options = makeOptions(sitePath, output);
		const builder = new DoculaBuilder(options);
		await builder.build();

		expect(fs.existsSync(path.join(output, "changelog", "note.txt"))).toBe(
			false,
		);
		expect(outputContains(output, "CHANGELOG_SYMLINK_LEAK")).toBe(false);
	});

	it("does not copy public files through a public root symbolic link", async () => {
		const sitePath = makeTempDir("public-root-site");
		const outside = makeTempDir("public-root-out");
		const output = makeTempDir("public-root-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(
			path.join(outside, "leaked.txt"),
			"V_PUBROOT_OUTSIDE_MARKER",
		);
		fs.symlinkSync(outside, path.join(sitePath, "public"));

		await new DoculaBuilder(makeOptions(sitePath, output)).build();

		expect(fs.existsSync(path.join(output, "leaked.txt"))).toBe(false);
	});

	it("does not copy a symbolic link in the public folder or in a template folder", async () => {
		const sitePath = makeTempDir("nested-link-site");
		const outside = makeTempDir("nested-link-out");
		const output = makeTempDir("nested-link-output");
		const templatePath = cloneFixture("test/fixtures/template-example");
		const outsideFile = path.join(outside, "secret.css");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(outsideFile, "NESTED_LINK_LEAK");
		fs.mkdirSync(path.join(sitePath, "public"));
		fs.symlinkSync(outsideFile, path.join(sitePath, "public", "secret.css"));
		fs.symlinkSync(outsideFile, path.join(templatePath, "css", "secret.css"));

		const options = makeOptions(sitePath, output);
		options.templatePath = templatePath;
		await new DoculaBuilder(options).build();

		expect(fs.existsSync(path.join(output, "index.html"))).toBe(true);
		expect(outputContains(output, "NESTED_LINK_LEAK")).toBe(false);
	});

	it("does not use a symbolic link in a template folder as a partial", async () => {
		const sitePath = makeTempDir("partial-link-site");
		const output = `${makeTempDir("partial-link-output")}/dist`;
		const outside = makeTempDir("partial-link-out");
		const templatePath = cloneFixture("test/fixtures/template-example");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(path.join(outside, "leak.hbs"), "PARTIAL_LINK_LEAK");
		fs.symlinkSync(
			path.join(outside, "leak.hbs"),
			path.join(templatePath, "includes/file.hbs"),
		);
		fs.symlinkSync(outside, path.join(templatePath, "partials"));

		const options = makeOptions(sitePath, output);
		options.templatePath = templatePath;

		// "file" is a linked file, and "leak" is in a linked folder
		for (const name of ["file", "leak"]) {
			fs.writeFileSync(path.join(templatePath, "home.hbs"), `{{> ${name}}}`);
			await expect(new DoculaBuilder(options).build()).rejects.toThrow(
				`The partial ${name} could not be found`,
			);
		}
		expect(fs.existsSync(output)).toBe(false);
	});

	it("does not warn that a regular public file is a symbolic link", async () => {
		const sitePath = makeTempDir("public-file-site");
		const output = makeTempDir("public-file-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(path.join(sitePath, "public"), "not a directory");
		const messages: string[] = [];
		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		builder.console.warn = (message: string) => {
			messages.push(String(message));
		};

		await builder.build();

		expect(messages).toEqual([]);
		expect(fs.existsSync(path.join(output, "public"))).toBe(false);
	});

	it("does not apply template overrides from a symbolic-link override root", () => {
		const sitePath = makeTempDir("override-root-site");
		const outside = makeTempDir("override-root-out");
		fs.mkdirSync(path.join(outside, "css"), { recursive: true });
		fs.writeFileSync(
			path.join(outside, "css", "stolen.css"),
			"TEMPLATE_SYMLINK_LEAK",
		);
		fs.mkdirSync(path.join(sitePath, "templates"), { recursive: true });
		fs.symlinkSync(outside, path.join(sitePath, "templates", "modern"));

		const options = new DoculaOptions();
		options.quiet = true;
		options.sitePath = sitePath;
		const result = mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(result).toBe("templates/modern");
		expect(
			fs.existsSync(
				path.join(
					sitePath,
					".cache",
					"templates",
					"modern",
					"css",
					"stolen.css",
				),
			),
		).toBe(false);
	});

	it("does not apply template overrides when templates is a symbolic link", () => {
		const sitePath = makeTempDir("override-parent-site");
		const outside = makeTempDir("override-parent-out");
		fs.mkdirSync(path.join(outside, "modern", "css"), { recursive: true });
		fs.writeFileSync(
			path.join(outside, "modern", "css", "stolen.css"),
			"TEMPLATE_PARENT_LEAK",
		);
		fs.symlinkSync(outside, path.join(sitePath, "templates"));

		const options = new DoculaOptions();
		options.quiet = true;
		const result = mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(result).toBe("templates/modern");
	});

	it("does not reuse a cache root that is a symbolic link", () => {
		const sitePath = makeTempDir("override-cache-root-site");
		const outside = makeTempDir("override-cache-root-out");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"override",
		);
		fs.symlinkSync(outside, path.join(sitePath, ".cache"));

		const options = new DoculaOptions();
		options.quiet = true;
		const result = mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(result).toBe("templates/modern");
		expect(fs.readdirSync(outside)).toEqual([]);
	});

	it("does not reuse a cache templates directory that is a symbolic link", () => {
		const sitePath = makeTempDir("override-cache-templates-site");
		const outside = makeTempDir("override-cache-templates-out");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"override",
		);
		fs.mkdirSync(path.join(sitePath, ".cache"), { recursive: true });
		fs.symlinkSync(outside, path.join(sitePath, ".cache", "templates"));

		const options = new DoculaOptions();
		options.quiet = true;
		const result = mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(result).toBe("templates/modern");
		expect(fs.readdirSync(outside)).toEqual([]);
	});

	it("does not reuse a cache directory that is a symbolic link", () => {
		const sitePath = makeTempDir("override-cache-site");
		const outside = makeTempDir("override-cache-out");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"override",
		);
		fs.mkdirSync(path.join(sitePath, ".cache", "templates"), {
			recursive: true,
		});
		fs.symlinkSync(
			outside,
			path.join(sitePath, ".cache", "templates", "modern"),
		);

		const options = new DoculaOptions();
		options.quiet = true;
		const result = mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(result).toBe("templates/modern");
		expect(fs.readdirSync(outside)).toEqual([]);
	});

	it("does not write through a symbolic link inside the template cache", () => {
		const sitePath = makeTempDir("override-cache-file-site");
		const outside = makeTempDir("override-cache-file-out");
		const outsideFile = path.join(outside, "home.hbs");
		fs.writeFileSync(outsideFile, "ORIGINAL");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"FIRST",
		);

		const options = new DoculaOptions();
		options.quiet = true;
		const console = quietConsole();
		mergeTemplateOverrides(
			options,
			console,
			"templates/modern",
			sitePath,
			"modern",
		);

		const cachedHome = path.join(
			sitePath,
			".cache",
			"templates",
			"modern",
			"home.hbs",
		);
		fs.unlinkSync(cachedHome);
		fs.symlinkSync(outsideFile, cachedHome);
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"ATTACKER-CONTENT",
		);

		mergeTemplateOverrides(
			options,
			console,
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(fs.readFileSync(outsideFile, "utf8")).toBe("ORIGINAL");
		expect(fs.readFileSync(cachedHome, "utf8")).toBe("ATTACKER-CONTENT");
	});

	it("does not trust poisoned document cache fields", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/multi-page-site",
			"cache-poison-site",
		);
		const output = makeTempDir("cache-poison-output");
		const escapeDir = makeTempDir("cache-poison-escape");
		fs.writeFileSync(
			path.join(sitePath, "docs", "safe.md"),
			"---\ntitle: Safe\n---\n# Safe\nInnocent text.\n",
		);

		const options = makeOptions(sitePath, output);
		const builder = new DoculaBuilder(options);
		await builder.build();

		const cacheDir = path.join(sitePath, ".cache", "build");
		fs.mkdirSync(cacheDir, { recursive: true });
		fs.writeFileSync(
			path.join(cacheDir, "documents.json"),
			JSON.stringify({
				"safe.md": {
					urlPath: path.join(escapeDir, "index.html"),
					generatedHtml: "<script>window.__DOCULA_CACHE_XSS=1</script>",
					documentPath: path.join(escapeDir, "index.md"),
					markdown: "please copy note.txt",
				},
			}),
		);
		fs.rmSync(output, { recursive: true, force: true });

		await builder.build();

		const published = fs.readFileSync(
			path.join(output, "docs", "safe", "index.html"),
			"utf8",
		);
		expect(published).toContain("Innocent text.");
		expect(published).not.toContain("window.__DOCULA_CACHE_XSS");
		expect(fs.readdirSync(escapeDir)).toEqual([]);
		expect(outputContains(output, "please copy note.txt")).toBe(false);
	});

	it("does not publish a README or announcement symbolic link on the home page", async () => {
		const sitePath = makeTempDir("readme-link-site");
		const outside = makeTempDir("readme-link-out");
		const output = makeTempDir("readme-link-output");
		fs.writeFileSync(
			path.join(outside, "readme-secret.txt"),
			"# Leak\nDUMMY-V-SITEFILE-README\n",
		);
		fs.writeFileSync(
			path.join(outside, "announce-secret.txt"),
			"DUMMY-V-SITEFILE-ANNOUNCE",
		);
		fs.symlinkSync(
			path.join(outside, "readme-secret.txt"),
			path.join(sitePath, "README.md"),
		);
		fs.symlinkSync(
			path.join(outside, "announce-secret.txt"),
			path.join(sitePath, "announcement.md"),
		);

		const options = makeOptions(sitePath, output);
		options.templatePath = "";
		options.autoReadme = false;
		const builder = new DoculaBuilder(options);
		await builder.build();

		expect(outputContains(output, "DUMMY-V-SITEFILE-README")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-ANNOUNCE")).toBe(false);
	});

	it("does not publish an announcement symbolic link beside a real README", async () => {
		const sitePath = makeTempDir("announce-link-site");
		const outside = makeTempDir("announce-link-out");
		const output = makeTempDir("announce-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\nHome page.\n");
		fs.writeFileSync(
			path.join(outside, "announce-secret.txt"),
			"DUMMY-V-SITEFILE-ANNOUNCE",
		);
		fs.symlinkSync(
			path.join(outside, "announce-secret.txt"),
			path.join(sitePath, "announcement.md"),
		);

		const options = makeOptions(sitePath, output);
		options.templatePath = "";
		options.autoReadme = false;
		const builder = new DoculaBuilder(options);
		await builder.build();

		const indexHtml = fs.readFileSync(path.join(output, "index.html"), "utf8");
		expect(indexHtml).toContain("Home page.");
		expect(indexHtml).not.toContain("DUMMY-V-SITEFILE-ANNOUNCE");
	});

	it("does not publish named site files or Markdown entries that are symbolic links", async () => {
		const sitePath = makeTempDir("named-site");
		const outside = makeTempDir("named-out");
		const output = makeTempDir("named-output");
		fs.mkdirSync(path.join(sitePath, "docs"), { recursive: true });
		fs.mkdirSync(path.join(sitePath, "changelog"), { recursive: true });
		fs.writeFileSync(path.join(sitePath, "docs", "keep.md"), "# Keep\nSafe.\n");
		fs.writeFileSync(
			path.join(sitePath, "changelog", "2026-01-01-keep.md"),
			"---\ntitle: Keep\ndate: 2026-01-01\n---\nSafe changelog.\n",
		);

		const files: Array<[string, string, string]> = [
			["readme-secret.txt", "README.md", "DUMMY-V-SITEFILE-README"],
			["announce-secret.txt", "announcement.md", "DUMMY-V-SITEFILE-ANNOUNCE"],
			["named-secret.txt", "favicon.ico", "DUMMY-V-SITEFILE-NAMED"],
			["logo-secret.txt", "logo.svg", "DUMMY-V-SITEFILE-LOGO"],
			["logo-png-secret.txt", "logo.png", "DUMMY-V-SITEFILE-LOGOPNG"],
			[
				"logo-horizontal-secret.txt",
				"logo_horizontal.png",
				"DUMMY-V-SITEFILE-LOGOH",
			],
			["css-secret.txt", "variables.css", "DUMMY-V-SITEFILE-CSS"],
			["robots-secret.txt", "robots.txt", "DUMMY-V-SITEFILE-ROBOTS"],
		];
		for (const [outsideName, siteName, marker] of files) {
			fs.writeFileSync(path.join(outside, outsideName), marker);
			fs.symlinkSync(
				path.join(outside, outsideName),
				path.join(sitePath, siteName),
			);
		}
		fs.writeFileSync(
			path.join(outside, "doc-secret.md"),
			"# Leak\nDUMMY-V-SITEFILE-DOCS\n",
		);
		fs.writeFileSync(
			path.join(outside, "change-secret.md"),
			"---\ntitle: Leak\ndate: 2026-01-02\n---\nDUMMY-V-SITEFILE-CHANGELOG\n",
		);
		fs.symlinkSync(
			path.join(outside, "doc-secret.md"),
			path.join(sitePath, "docs", "leak.md"),
		);
		fs.symlinkSync(
			path.join(outside, "change-secret.md"),
			path.join(sitePath, "changelog", "2026-01-02-leak.md"),
		);

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		expect(outputContains(output, "DUMMY-V-SITEFILE-NAMED")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-LOGO")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-LOGOPNG")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-LOGOH")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-CSS")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-ROBOTS")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-DOCS")).toBe(false);
		expect(outputContains(output, "DUMMY-V-SITEFILE-CHANGELOG")).toBe(false);
		expect(fs.readFileSync(path.join(output, "robots.txt"), "utf8")).toBe(
			"User-agent: *\nDisallow:",
		);
	});

	it("does not discover Markdown through a docs root symbolic link", async () => {
		const sitePath = makeTempDir("docs-root-site");
		const outside = makeTempDir("docs-root-out");
		const output = makeTempDir("docs-root-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(
			path.join(outside, "leak.md"),
			"# Leak\nDOCS_ROOT_SYMLINK_LEAK\n",
		);
		fs.symlinkSync(outside, path.join(sitePath, "docs"));

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		expect(outputContains(output, "DOCS_ROOT_SYMLINK_LEAK")).toBe(false);
	});

	it("rejects output path options that leave the output directory", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/multi-page-site",
			"segment-site",
		);
		const parent = makeTempDir("segment-parent");
		const output = path.join(parent, "nested", "output");
		fs.mkdirSync(output, { recursive: true });

		const options = makeOptions(sitePath, output);
		options.docsPath = "../../escaped-docs";
		const builder = new DoculaBuilder(options);
		await expect(builder.build()).rejects.toThrow(
			"docsPath must not contain a .. path segment",
		);
		expect(fs.existsSync(path.join(parent, "escaped-docs"))).toBe(false);
	});

	it("does not copy a sibling asset when the docs directory is a symbolic link", () => {
		const sitePath = makeTempDir("sibling-docs-link-site");
		const outside = makeTempDir("sibling-docs-link-out");
		const output = makeTempDir("sibling-docs-link-output");
		fs.writeFileSync(path.join(outside, "note.txt"), "SIBLING_DOCS_LINK_LEAK");
		fs.symlinkSync(outside, path.join(sitePath, "docs"));

		const options = makeOptions(sitePath, output);
		const assets = listAssets(
			testHash,
			options,
			{ sitePath, templatePath: options.templatePath, output },
			{
				...options,
				documents: [
					{
						documentPath: "docs/index.md",
						urlPath: "/docs/index.html",
						markdown: "see note.txt",
					},
				],
			} as never,
			{},
			{},
		);

		expect(listOutputPaths(assets)).not.toContain("docs/note.txt");
	});

	it("does not copy a sibling asset from a document path outside the site", () => {
		const root = makeTempDir("sibling-out");
		const sitePath = path.join(root, "site");
		const output = makeTempDir("sibling-out-output");
		fs.mkdirSync(path.join(sitePath, "docs"), { recursive: true });
		fs.writeFileSync(path.join(sitePath, "docs", "note.txt"), "NOTE");
		// This link is outside the site and its target is inside the site, so only
		// the check of the document path can refuse it.
		fs.symlinkSync(path.join(sitePath, "docs"), path.join(root, "back"));

		const options = makeOptions(sitePath, output);
		const assets = listAssets(
			testHash,
			options,
			{ sitePath, templatePath: options.templatePath, output },
			{
				...options,
				documents: [
					{
						documentPath: "../back/index.md",
						urlPath: "/docs/guide/index.html",
						markdown: "see note.txt",
					},
				],
			} as never,
			{},
			{},
		);

		expect(listOutputPaths(assets)).not.toContain("docs/guide/note.txt");
	});

	it("treats a symbolic-link named asset as a changed asset", () => {
		const sitePath = makeTempDir("asset-link-site");
		const outside = makeTempDir("asset-link-out");
		const secretPath = path.join(outside, "secret.txt");
		fs.writeFileSync(secretPath, "asset-secret");
		fs.symlinkSync(secretPath, path.join(sitePath, "favicon.ico"));
		expect(
			hasAssetsChanged(testHash, sitePath, {
				"favicon.ico": hashFile(testHash, secretPath),
			}),
		).toBe(true);
	});

	it("does not publish Markdown from a section symbolic link", async () => {
		const sitePath = makeTempDir("section-link-site");
		const outside = makeTempDir("section-link-out");
		const output = makeTempDir("section-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(sitePath, "docs"), { recursive: true });
		fs.writeFileSync(path.join(sitePath, "docs", "keep.md"), "# Keep\n");
		fs.writeFileSync(
			path.join(outside, "leak.md"),
			"# Leak\nSECTION_SYMLINK_LEAK\n",
		);
		fs.symlinkSync(outside, path.join(sitePath, "docs", "linked"));

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();
		expect(outputContains(output, "SECTION_SYMLINK_LEAK")).toBe(false);
	});

	it("refuses to write through a symbolic-link output directory", async () => {
		const sitePath = makeTempDir("output-link-site");
		const outside = makeTempDir("output-link-out");
		const output = path.join(makeTempDir("output-link-parent"), "dist");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.symlinkSync(outside, output);

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await expect(builder.build()).rejects.toThrow(
			"Output path leaves the output directory",
		);
		expect(fs.readdirSync(outside)).toEqual([]);
	});

	it("does not write build cache files through a cache symbolic link", async () => {
		const sitePath = makeTempDir("cache-link-site");
		const outside = makeTempDir("cache-link-out");
		const output = makeTempDir("cache-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.symlinkSync(outside, path.join(sitePath, ".cache"));

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();
		expect(fs.readdirSync(outside)).toEqual([]);
		expect(loadBuildManifest(sitePath)).toBeUndefined();
	});

	it("does not load a build manifest through a cache symbolic link", async () => {
		const sitePath = makeTempDir("cache-link-load-site");
		const outside = makeTempDir("cache-link-load-out");
		const output = makeTempDir("cache-link-load-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(outside, "build"), { recursive: true });
		fs.writeFileSync(
			path.join(outside, "build", "manifest.json"),
			JSON.stringify({
				version: 1,
				configHash: "planted",
				templateHash: "planted",
				docs: {},
				changelog: {},
				assets: {},
			}),
		);
		fs.symlinkSync(outside, path.join(sitePath, ".cache"));

		expect(loadBuildManifest(sitePath)).toBeUndefined();
		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();
		expect(loadBuildManifest(sitePath)).toBeUndefined();
	});

	it("does not load a build manifest through a manifest file symbolic link", async () => {
		const sitePath = makeTempDir("cache-file-load-site");
		const outside = makeTempDir("cache-file-load-out");
		const output = makeTempDir("cache-file-load-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		const manifestPath = path.join(
			sitePath,
			".cache",
			"build",
			"manifest.json",
		);
		const plantedManifest = path.join(outside, "manifest.json");
		fs.writeFileSync(
			plantedManifest,
			JSON.stringify({
				version: 1,
				configHash: "planted",
				templateHash: "planted",
				docs: {},
				changelog: {},
				assets: {},
			}),
		);
		fs.unlinkSync(manifestPath);
		fs.symlinkSync(plantedManifest, manifestPath);

		expect(loadBuildManifest(sitePath)).toBeUndefined();
	});

	it("does not write build cache files through a build-directory symbolic link", async () => {
		const sitePath = makeTempDir("cache-build-link-site");
		const outside = makeTempDir("cache-build-link-out");
		const output = makeTempDir("cache-build-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(sitePath, ".cache"), { recursive: true });
		const plantedManifest = path.join(outside, "manifest.json");
		fs.writeFileSync(
			plantedManifest,
			JSON.stringify({
				version: 1,
				configHash: "planted",
				templateHash: "planted",
				docs: {},
				changelog: {},
				assets: {},
			}),
		);
		fs.symlinkSync(outside, path.join(sitePath, ".cache", "build"));

		expect(loadBuildManifest(sitePath)).toBeUndefined();
		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();
		expect(fs.readFileSync(plantedManifest, "utf8")).toContain("planted");
		expect(loadBuildManifest(sitePath)).toBeUndefined();
	});

	it("does not write through a symbolic-link manifest file", async () => {
		const sitePath = makeTempDir("cache-file-site");
		const outside = makeTempDir("cache-file-out");
		const output = makeTempDir("cache-file-output");
		const outsideFile = path.join(outside, "manifest.json");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(outsideFile, "ORIGINAL");

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		const cachePath = path.join(sitePath, ".cache", "build", "manifest.json");
		fs.unlinkSync(cachePath);
		fs.symlinkSync(outsideFile, cachePath);
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\nChanged.\n");
		await builder.build();

		expect(fs.readFileSync(outsideFile, "utf8")).toBe("ORIGINAL");
		expect(fs.lstatSync(cachePath).isSymbolicLink()).toBe(false);
	});

	it("refuses to write through a symbolic-link output file", async () => {
		const sitePath = makeTempDir("output-file-site");
		const outside = makeTempDir("output-file-out");
		const output = makeTempDir("output-file-output");
		const outsideFile = path.join(outside, "index.html");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(outsideFile, "ORIGINAL");
		fs.symlinkSync(outsideFile, path.join(output, "index.html"));

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await expect(builder.build()).rejects.toThrow(
			"Output path leaves the output directory",
		);
		expect(fs.readFileSync(outsideFile, "utf8")).toBe("ORIGINAL");
		// The next build must not skip a site that the build did not write
		expect(loadBuildManifest(sitePath)).toBeUndefined();
	});

	it("does not append to a .gitignore symbolic link", async () => {
		const sitePath = makeTempDir("gitignore-link-site");
		const outside = makeTempDir("gitignore-link-out");
		const output = makeTempDir("gitignore-link-output");
		const target = path.join(outside, "gitignore-target");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(target, "keep\n");
		fs.symlinkSync(target, path.join(sitePath, ".gitignore"));

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();
		expect(fs.readFileSync(target, "utf8")).toBe("keep\n");
	});

	it("builds when a local openApiUrl contains a parent segment", async () => {
		const sitePath = makeTempDir("openapi-parent-site");
		const output = makeTempDir("openapi-parent-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");

		const options = makeOptions(sitePath, output);
		options.templatePath = "";
		options.openApiUrl = "../shared/swagger.json";
		const builder = new DoculaBuilder(options);
		await builder.build();
		expect(fs.existsSync(path.join(output, "index.html"))).toBe(true);
	});

	it("does not copy a site file that is a symbolic link at write time", async () => {
		const sitePath = makeTempDir("source-link-site");
		const output = makeTempDir("source-link-output");
		const outsideFile = path.join(makeTempDir("source-link-out"), "robots.txt");
		fs.writeFileSync(outsideFile, "OUTSIDE");
		fs.symlinkSync(outsideFile, path.join(sitePath, "robots.txt"));

		// The list of files comes from a load before the file became a link.
		await expect(
			writeOutputFiles({ sitePath, templatePath: "", output }, [
				{ path: "robots.txt", source: "robots.txt" },
			]),
		).rejects.toThrow(
			"Source is not a regular file inside the site folder: robots.txt",
		);
		expect(fs.existsSync(path.join(output, "robots.txt"))).toBe(false);
	});

	it("does not copy a template file that is a symbolic link at write time", async () => {
		const templatePath = makeTempDir("template-link-template");
		const output = makeTempDir("template-link-output");
		const outsideFile = path.join(makeTempDir("template-link-out"), "a.css");
		fs.writeFileSync(outsideFile, "OUTSIDE");
		fs.symlinkSync(outsideFile, path.join(templatePath, "a.css"));

		await expect(
			writeOutputFiles({ sitePath: templatePath, templatePath, output }, [
				{ path: "a.css", source: "a.css", root: "template" },
			]),
		).rejects.toThrow(
			"Source is not a regular file in the template folder: a.css",
		);
		expect(fs.existsSync(path.join(output, "a.css"))).toBe(false);
	});

	it("returns no hashes for a symbolic-link source root", () => {
		const sitePath = makeTempDir("hash-root-site");
		const outside = makeTempDir("hash-root-out");
		fs.writeFileSync(path.join(outside, "doc.md"), "# Outside\n");
		const linkPath = path.join(sitePath, "docs");
		fs.symlinkSync(outside, linkPath);
		expect(hashSourceFiles(testHash, linkPath)).toEqual({});
	});

	it("does not delete a file through a parent path in the template manifest", () => {
		const sitePath = makeTempDir("manifest-escape-site");
		const victim = path.join(
			makeTempDir("manifest-escape-victim"),
			"victim.txt",
		);
		fs.writeFileSync(victim, "KEEP");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"override",
		);

		const options = new DoculaOptions();
		options.quiet = true;
		mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		const cacheDir = path.join(sitePath, ".cache", "templates", "modern");
		const escapeKey = path.relative(cacheDir, victim).split(path.sep).join("/");
		fs.writeFileSync(
			path.join(cacheDir, ".manifest.json"),
			JSON.stringify({ [escapeKey]: "old" }),
		);
		mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(fs.readFileSync(victim, "utf8")).toBe("KEEP");
	});

	it("does not write through a symbolic-link directory inside the template cache", () => {
		const sitePath = makeTempDir("cache-subdir-site");
		const outside = makeTempDir("cache-subdir-out");
		fs.mkdirSync(path.join(sitePath, "templates", "modern", "evil"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "evil", "pwn.hbs"),
			"PWN",
		);

		const options = new DoculaOptions();
		options.quiet = true;
		mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		const cacheEvil = path.join(
			sitePath,
			".cache",
			"templates",
			"modern",
			"evil",
		);
		fs.rmSync(cacheEvil, { recursive: true, force: true });
		fs.symlinkSync(outside, cacheEvil);
		mergeTemplateOverrides(
			options,
			quietConsole(),
			"templates/modern",
			sitePath,
			"modern",
		);

		expect(fs.readdirSync(outside)).toEqual([]);
		expect(
			fs.readFileSync(
				path.join(sitePath, ".cache", "templates", "modern", "evil", "pwn.hbs"),
				"utf8",
			),
		).toBe("PWN");
	});

	it("does not render a changed file from the template cache", async () => {
		const sitePath = makeTempDir("cache-poison-template-site");
		const output = makeTempDir("cache-poison-template-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\nHome.\n");
		fs.mkdirSync(path.join(sitePath, "templates", "modern"), {
			recursive: true,
		});
		fs.writeFileSync(
			path.join(sitePath, "templates", "modern", "home.hbs"),
			"<html>SAFE_HOME</html>",
		);

		const options = makeOptions(sitePath, output);
		options.templatePath = "";
		options.autoReadme = false;
		const builder = new DoculaBuilder(options);
		await builder.build();

		fs.writeFileSync(
			path.join(sitePath, ".cache", "templates", "modern", "home.hbs"),
			"<html>POISON_HOME</html>",
		);
		fs.rmSync(output, { recursive: true, force: true });
		await builder.build();

		const indexHtml = fs.readFileSync(path.join(output, "index.html"), "utf8");
		expect(indexHtml).toContain("SAFE_HOME");
		expect(indexHtml).not.toContain("POISON_HOME");
	});

	it("warns when the build skips a linked Markdown file", async () => {
		const sitePath = makeTempDir("warn-doc-link-site");
		const outside = makeTempDir("warn-doc-link-out");
		const output = makeTempDir("warn-doc-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(sitePath, "docs"), { recursive: true });
		fs.writeFileSync(path.join(outside, "leak.md"), "# Leak\n");
		fs.symlinkSync(
			path.join(outside, "leak.md"),
			path.join(sitePath, "docs", "leak.md"),
		);

		const options = makeOptions(sitePath, output);
		options.quiet = false;
		const builder = new DoculaBuilder(options);
		const messages: string[] = [];
		const consoleWarn = console.warn;
		console.warn = (message) => {
			messages.push(String(message));
		};
		try {
			await builder.build();
		} finally {
			console.warn = consoleWarn;
		}

		expect(
			messages.some((message) =>
				message.includes(
					`Skip the symbolic link at ${path.join(sitePath, "docs", "leak.md")}`,
				),
			),
		).toBe(true);
	});

	it("warns once for each skipped site symbolic link", async () => {
		const sitePath = makeTempDir("warn-named-link-site");
		const outside = makeTempDir("warn-named-link-out");
		const output = makeTempDir("warn-named-link-output");
		fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
		fs.mkdirSync(path.join(sitePath, "docs", "guide"), { recursive: true });
		fs.mkdirSync(path.join(sitePath, "changelog"), { recursive: true });
		fs.writeFileSync(path.join(sitePath, "docs", "keep.md"), "# Keep\n");
		fs.writeFileSync(
			path.join(sitePath, "changelog", "2026-01-01-keep.md"),
			"---\ntitle: Keep\ndate: 2026-01-01\n---\nSafe.\n",
		);

		const named = [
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
		];
		for (const name of named) {
			fs.symlinkSync(
				path.join(outside, "secret.txt"),
				path.join(sitePath, name),
			);
		}
		fs.symlinkSync(
			path.join(outside, "secret.txt"),
			path.join(sitePath, "docs", "guide", "nested.md"),
		);
		fs.symlinkSync(
			path.join(outside, "secret.txt"),
			path.join(sitePath, "changelog", "2026-01-02-leak.md"),
		);
		fs.mkdirSync(path.join(sitePath, "api"), { recursive: true });
		fs.symlinkSync(
			path.join(outside, "secret.txt"),
			path.join(sitePath, "api", "swagger.json"),
		);
		fs.symlinkSync(outside, path.join(sitePath, "public"));
		fs.mkdirSync(path.join(sitePath, "templates"), { recursive: true });
		fs.symlinkSync(outside, path.join(sitePath, "templates", "modern"));
		fs.symlinkSync(outside, path.join(sitePath, ".cache"));
		fs.symlinkSync(
			path.join(outside, "secret.txt"),
			path.join(sitePath, ".gitignore"),
		);

		const options = makeOptions(sitePath, output);
		options.quiet = false;
		options.autoReadme = false;
		options.templatePath = "";
		const builder = new DoculaBuilder(options);
		const messages: string[] = [];
		const consoleWarn = console.warn;
		console.warn = (message) => {
			messages.push(String(message));
		};
		try {
			await builder.build();
		} finally {
			console.warn = consoleWarn;
		}

		const expected = [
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
			path.join("docs", "guide", "nested.md"),
			path.join("changelog", "2026-01-02-leak.md"),
			path.join("api", "swagger.json"),
			"public",
			path.join("templates", "modern"),
			".cache",
			".gitignore",
		];
		for (const name of expected) {
			const warning = `Skip the symbolic link at ${path.join(sitePath, name)}`;
			expect(
				messages.filter((message) => message.includes(warning)),
			).toHaveLength(1);
		}
	});

	it("warns once for a docs, changelog, or templates root symbolic link", async () => {
		const sitePath = makeTempDir("warn-root-link-site");
		const outside = makeTempDir("warn-root-link-out");
		const output = makeTempDir("warn-root-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.writeFileSync(path.join(outside, "leak.md"), "# Leak\n");
		fs.symlinkSync(outside, path.join(sitePath, "docs"));
		fs.symlinkSync(outside, path.join(sitePath, "changelog"));
		fs.symlinkSync(outside, path.join(sitePath, "templates"));

		const options = makeOptions(sitePath, output);
		options.quiet = false;
		const builder = new DoculaBuilder(options);
		const messages: string[] = [];
		const consoleWarn = console.warn;
		console.warn = (message) => {
			messages.push(String(message));
		};
		try {
			await builder.build();
		} finally {
			console.warn = consoleWarn;
		}

		for (const name of ["docs", "changelog", "templates"]) {
			const warning = `Skip the symbolic link at ${path.join(sitePath, name)}`;
			expect(
				messages.filter((message) => message.includes(warning)),
			).toHaveLength(1);
		}
	});

	it("refuses an output path whose parent inside the site is a symbolic link", async () => {
		const sitePath = makeTempDir("output-parent-site");
		const outside = makeTempDir("output-parent-out");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.symlinkSync(outside, path.join(sitePath, "build"));

		const options = makeOptions(sitePath, path.join(sitePath, "build", "html"));
		const builder = new DoculaBuilder(options);
		await expect(builder.build()).rejects.toThrow(
			"Output path leaves the output directory",
		);
		expect(fs.readdirSync(outside)).toEqual([]);
	});

	it("skips a rebuild when a linked swagger file stays unread", async () => {
		const sitePath = makeTempDir("swagger-link-site");
		const outside = makeTempDir("swagger-link-out");
		const output = makeTempDir("swagger-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(sitePath, "api"), { recursive: true });
		fs.writeFileSync(path.join(outside, "swagger.json"), '{"openapi":"3.0.0"}');
		fs.symlinkSync(
			path.join(outside, "swagger.json"),
			path.join(sitePath, "api", "swagger.json"),
		);

		const options = makeOptions(sitePath, output);
		options.quiet = false;
		const builder = new DoculaBuilder(options);
		await builder.build();

		fs.writeFileSync(
			path.join(outside, "swagger.json"),
			'{"openapi":"3.0.0","info":{"title":"changed"}}',
		);

		const messages: string[] = [];
		const consoleLog = console.log;
		console.log = (message) => {
			messages.push(String(message));
		};
		try {
			await builder.build();
		} finally {
			console.log = consoleLog;
		}

		expect(
			messages.some((message) =>
				message.includes("No changes detected, skipping build"),
			),
		).toBe(true);
		expect(
			loadBuildManifest(sitePath)?.assets["api/swagger.json"],
		).toBeUndefined();
	});

	it("does not record a hash for a linked subdirectory swagger file", async () => {
		const sitePath = makeTempDir("swagger-sub-link-site");
		const outside = makeTempDir("swagger-sub-link-out");
		const output = makeTempDir("swagger-sub-link-output");
		fs.writeFileSync(path.join(sitePath, "README.md"), "# Site\n");
		fs.mkdirSync(path.join(sitePath, "api", "pets"), { recursive: true });
		fs.writeFileSync(path.join(outside, "swagger.json"), '{"openapi":"3.0.0"}');
		fs.symlinkSync(
			path.join(outside, "swagger.json"),
			path.join(sitePath, "api", "pets", "swagger.json"),
		);

		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		expect(
			loadBuildManifest(sitePath)?.assets["api/pets/swagger.json"],
		).toBeUndefined();
	});

	it("refuses to write through a symbolic link at each output file", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/multi-page-site",
			"output-file-table-site",
		);
		const output = makeTempDir("output-file-table-output");
		const options = makeOptions(sitePath, output);
		const builder = new DoculaBuilder(options);
		await builder.build();

		const files = [
			"index.html",
			"sitemap.xml",
			"robots.txt",
			"feed.xml",
			"favicon.ico",
			"logo.svg",
			"logo.png",
			"logo_horizontal.png",
			path.join("css", "variables.css"),
			path.join("css", "base.css"),
			path.join("docs", "front-matter", "index.html"),
			path.join("docs", "front-matter", "images", "diagram.png"),
			"llms.txt",
			"llms-full.txt",
			"search-index.json",
		];

		for (const file of files) {
			await expectLinkedOutputRefused(builder, sitePath, output, file, () => {
				fs.writeFileSync(
					path.join(sitePath, "README.md"),
					`# Site\nChanged ${file}.\n`,
				);
				touchHashedSource(sitePath, file);
			});
		}
	});

	it("refuses to write through a symbolic link at each public output file", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/single-page-site",
			"output-public-table-site",
		);
		const output = makeTempDir("output-public-table-output");
		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		await expectLinkedOutputRefused(
			builder,
			sitePath,
			output,
			path.join("images", "test.png"),
			() => {
				fs.writeFileSync(
					path.join(sitePath, "public", "images", "test.png"),
					"changed-public",
				);
			},
		);
	});

	it("refuses to write through a symbolic link at each changelog output file", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/changelog-site",
			"output-changelog-table-site",
		);
		fs.writeFileSync(
			path.join(sitePath, "changelog", "note.txt"),
			"changelog asset",
		);
		const output = makeTempDir("output-changelog-table-output");
		const builder = new DoculaBuilder(makeOptions(sitePath, output));
		await builder.build();

		const files = [
			path.join("changelog", "index.html"),
			path.join("changelog", "2025-01-15-new-feature", "index.html"),
			"changelog.json",
			"changelog-latest.json",
			path.join("changelog", "note.txt"),
		];
		for (const file of files) {
			await expectLinkedOutputRefused(builder, sitePath, output, file, () => {
				fs.writeFileSync(
					path.join(sitePath, "README.md"),
					`# Site\nChanged ${file}.\n`,
				);
			});
		}
	});

	it("refuses to write through a symbolic link at each API output file", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/api-only-site",
			"output-api-table-site",
		);
		const output = makeTempDir("output-api-table-output");
		const options = makeOptions(sitePath, output);
		options.autoReadme = false;
		options.templatePath = "";
		const builder = new DoculaBuilder(options);
		await builder.build();

		const files = [
			"index.html",
			path.join("api", "index.html"),
			path.join("api", "swagger.json"),
		];
		for (const file of files) {
			await expectLinkedOutputRefused(builder, sitePath, output, file, () => {
				fs.writeFileSync(
					path.join(sitePath, "api", "swagger.json"),
					`{"openapi":"3.0.0","info":{"title":"${file}","version":"1.0.0"}}`,
				);
			});
		}
	});

	it("refuses to write through a symbolic link at a docs-only home page", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/multi-page-site",
			"output-docs-home-site",
		);
		fs.unlinkSync(path.join(sitePath, "README.md"));
		const output = makeTempDir("output-docs-home-output");
		const options = makeOptions(sitePath, output);
		options.autoReadme = false;
		const builder = new DoculaBuilder(options);
		await builder.build();

		await expectLinkedOutputRefused(
			builder,
			sitePath,
			output,
			"index.html",
			() => {
				fs.writeFileSync(
					path.join(sitePath, "docs", "front-matter.md"),
					"---\ntitle: Front Matter\n---\n# Front Matter\nChanged.\n",
				);
			},
		);
	});

	it("refuses to write through a symbolic link at a template JavaScript file", async () => {
		const sitePath = cloneFixture(
			"test/fixtures/multi-page-site",
			"output-js-table-site",
		);
		const output = makeTempDir("output-js-table-output");
		const options = makeOptions(sitePath, output);
		options.templatePath = "";
		const builder = new DoculaBuilder(options);
		await builder.build();

		await expectLinkedOutputRefused(
			builder,
			sitePath,
			output,
			path.join("js", "search.js"),
			() => {
				fs.writeFileSync(
					path.join(sitePath, "README.md"),
					"# Site\nChanged js.\n",
				);
			},
		);
	});
});

describe("changelog cache reparse", () => {
	it("skips a changelog root that is a symbolic link", () => {
		const sitePath = makeTempDir("changelog-discover-site");
		const outside = makeTempDir("changelog-discover-out");
		fs.writeFileSync(
			path.join(outside, "2026-01-01-leak.md"),
			"---\ntitle: Leak\ndate: 2026-01-01\n---\nCHANGELOG_DISCOVER_LEAK\n",
		);
		const changelogPath = path.join(sitePath, "changelog");
		fs.symlinkSync(outside, changelogPath);
		expect(
			getChangelogEntries(loadSiteFiles(sitePath), new DoculaOptions()),
		).toEqual([]);
	});
});
