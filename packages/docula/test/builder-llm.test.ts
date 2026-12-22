import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder, type DoculaData } from "../src/builder.js";
import { DoculaOptions } from "../src/options.js";
import { loadOpenApiSpecFile, loadSiteFiles } from "../src/site-loader.js";
import {
	cleanupAfterEachBuildOnly,
	makeTempDir,
	setupGithubMock,
} from "./test-helpers.js";

vi.mock("@cacheable/net");

const defaultPathFields = {
	baseUrl: "",
	docsPath: "docs",
	apiPath: "api",
	changelogPath: "changelog",
	docsUrl: "/docs",
	apiUrl: "/api",
	changelogUrl: "/changelog",
};

describe("DoculaBuilder - LLM", () => {
	const _makeDoculaData = (): DoculaData => ({
		...defaultPathFields,
		siteUrl: "http://foo.com",
		siteTitle: "docula",
		siteDescription: "Beautiful Website for Your Projects",
		sitePath: "test/fixtures/single-page-site",
		templatePath: "test/fixtures/template-example",
		output: makeTempDir("sitemap-test"),
	});

	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	describe("Docula Builder - LLM Files", () => {
		it("should generate llms.txt and llms-full.txt for docs-only sites", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-docs-only");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output,
			};

			data.documents = builder.getDocuments(
				loadSiteFiles("test/fixtures/multi-page-site"),
				data,
			);

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				expect(fs.existsSync(`${output}/llms.txt`)).toBe(true);
				expect(fs.existsSync(`${output}/llms-full.txt`)).toBe(true);

				const llms = await fs.promises.readFile(`${output}/llms.txt`, "utf8");
				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);

				expect(llms).toContain(
					"[Full LLM Content](http://foo.com/llms-full.txt)",
				);
				expect(llms).toContain("## Documentation");
				expect(llms).toContain("(http://foo.com/docs/");
				expect(llmsFull).toContain("## Documentation");
				expect(llmsFull).toContain("## API Reference");
				expect(llmsFull).toContain("## Changelog");
				expect(llmsFull).toContain("## Beautiful Website for Your Projects");
				expect(llmsFull).toContain(
					"### docula\nURL: http://foo.com/docs/front-matter/\nDescription: Beautiful Website for Your Projects\n\n## Beautiful Website for Your Projects",
				);
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should include API link and local OpenAPI spec text in llms-full.txt", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-api-local-spec");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/mega-page-site-no-home-page",
				templatePath: "templates/modern",
				output,
				openApiSpecs: [
					{
						name: "API Reference",
						url: "/api/swagger.json",
						file: loadOpenApiSpecFile(
							"test/fixtures/mega-page-site-no-home-page",
							"/api/swagger.json",
						),
					},
				],
				hasApi: true,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);

				expect(llmsFull).toContain("## API Reference");
				expect(llmsFull).toContain("URL: http://foo.com/api");
				expect(llmsFull).toContain(
					"OpenAPI Spec URL: http://foo.com/api/swagger.json",
				);
				expect(llmsFull).toContain('"openapi": "3.0.3"');
				expect(llmsFull).toContain("Mock HTTP API");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should fall back to OpenAPI URL and preserve non-index doc URLs", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-openapi-fallback");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com/",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output,
				openApiSpecs: [{ name: "API Reference", url: "openapi.json?raw=1" }],
				hasApi: true,
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "Guide page",
						keywords: [],
						content: "# Guide",
						markdown: "# Guide",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/single-page-site/docs/guide.md",
						urlPath: "/guide.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llms = await fs.promises.readFile(`${output}/llms.txt`, "utf8");
				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);

				expect(llms).toContain("[Guide](http://foo.com/guide.html)");
				expect(llmsFull).toContain(
					"OpenAPI Spec URL: http://foo.com/openapi.json?raw=1",
				);
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should handle API section without openApiUrl", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-api-no-openapi");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output,
				hasApi: true,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);
				expect(llmsFull).toContain("## API Reference");
				expect(llmsFull).toContain("URL: http://foo.com/api");
				expect(llmsFull).not.toContain("OpenAPI Spec URL:");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should handle openApiUrl with query-only path", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-openapi-query-only");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output,
				openApiSpecs: [{ name: "API Reference", url: "?raw=1" }],
				hasApi: true,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);
				expect(llmsFull).toContain("OpenAPI Spec URL: http://foo.com/?raw=1");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should print the URL of the published copy of a local spec file", async () => {
			const sitePath = makeTempDir("llms-spec-url-site");
			const output = makeTempDir("llms-spec-url-output");
			fs.mkdirSync(`${sitePath}/api`);
			fs.writeFileSync(`${sitePath}/README.md`, "# Site\n\nHome page.\n");
			fs.writeFileSync(`${sitePath}/api/openapi.json`, '{"openapi":"3.0.0"}');

			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					siteUrl: "http://foo.com",
					baseUrl: "/base",
					openApiUrl: "/api/openapi.json?raw=1",
				}),
			);
			await builder.build();

			// The build publishes the file with the name swagger.json.
			expect(fs.existsSync(`${output}/api/swagger.json`)).toBe(true);
			const llmsFull = fs.readFileSync(`${output}/llms-full.txt`, "utf8");
			expect(llmsFull).toContain(
				"OpenAPI Spec URL: http://foo.com/base/api/swagger.json\n",
			);
			expect(llmsFull).not.toContain(sitePath);
		});

		it("should not read OpenAPI files outside sitePath", async () => {
			const root = makeTempDir("llms-safe-openapi");
			const sitePath = `${root}/site`;
			const output = makeTempDir("llms-safe-openapi-output");
			const externalMarker = "external-openapi-should-not-be-read";
			fs.mkdirSync(sitePath);
			fs.writeFileSync(`${sitePath}/README.md`, "# Site\n\nHome page.\n");
			fs.writeFileSync(
				`${root}/external.json`,
				`{"openapi":"3.0.0","info":{"title":"${externalMarker}"}}`,
			);

			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					siteUrl: "http://foo.com",
					openApiUrl: "../external.json",
				}),
			);
			await builder.build();

			const llmsFull = fs.readFileSync(`${output}/llms-full.txt`, "utf8");
			expect(llmsFull).toContain(
				"OpenAPI Spec URL: http://foo.com/../external.json",
			);
			expect(llmsFull).not.toContain(externalMarker);
		});

		it("should not read symbolic linked OpenAPI files", async () => {
			const sitePath = makeTempDir("llms-openapi-symlink-site");
			const output = makeTempDir("llms-openapi-symlink-output");
			const marker = "symlink-openapi-should-not-be-read";
			fs.mkdirSync(`${sitePath}/api`);
			fs.writeFileSync(`${sitePath}/README.md`, "# Site\n\nHome page.\n");
			fs.writeFileSync(
				`${sitePath}/api/real-swagger.json`,
				`{"openapi":"3.0.0","info":{"title":"${marker}"}}`,
			);
			fs.symlinkSync("real-swagger.json", `${sitePath}/api/swagger-link.json`);

			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					siteUrl: "http://foo.com",
					openApiUrl: "/api/swagger-link.json",
				}),
			);
			await builder.build();

			const llmsFull = fs.readFileSync(`${output}/llms-full.txt`, "utf8");
			expect(llmsFull).toContain(
				"OpenAPI Spec URL: http://foo.com/api/swagger-link.json",
			);
			expect(llmsFull).not.toContain(marker);
		});

		it("should include changelog landing and only latest 20 entries in llms.txt", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-changelog-index");
			const changelogEntries = Array.from({ length: 25 }, (_, index) => ({
				title: `Entry ${index + 1}`,
				date: `2025-01-${String(index + 1).padStart(2, "0")}`,
				formattedDate: `January ${index + 1}, 2025`,
				slug: `entry-${index + 1}`,
				content: `Content ${index + 1}`,
				generatedHtml: `<p>Content ${index + 1}</p>`,
				preview: `<p>Content ${index + 1}</p>`,
				urlPath: `/changelog/entry-${index + 1}/index.html`,
				lastModified: "2025-01-01",
			}));
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output,
				hasChangelog: true,
				changelogEntries,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llms = await fs.promises.readFile(`${output}/llms.txt`, "utf8");
				const changelogLines = llms.split("\n").filter((line) => {
					const urlMatch = line.match(/\((https?:\/\/[^)\s]+)\)/);
					if (!urlMatch) {
						return false;
					}

					const parsedUrl = new URL(urlMatch[1]);
					return (
						parsedUrl.host === "foo.com" &&
						parsedUrl.pathname.startsWith("/changelog/entry-")
					);
				});

				expect(llms).toContain("- [Changelog](http://foo.com/changelog)");
				expect(changelogLines).toHaveLength(20);
				expect(llms).toContain("Entry 1");
				expect(llms).toContain("Entry 20");
				expect(llms).not.toContain("Entry 21");
				expect(llms).not.toContain("Entry 25");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should include all changelog entries in llms-full.txt", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-full-changelog");
			const changelogEntries = Array.from({ length: 25 }, (_, index) => ({
				title: `Entry ${index + 1}`,
				date: `2025-01-${String(index + 1).padStart(2, "0")}`,
				formattedDate: `January ${index + 1}, 2025`,
				slug: `entry-${index + 1}`,
				content: `Content ${index + 1}`,
				generatedHtml: `<p>Content ${index + 1}</p>`,
				preview: `<p>Content ${index + 1}</p>`,
				urlPath: `/changelog/entry-${index + 1}/index.html`,
				lastModified: "2025-01-01",
			}));
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output,
				hasChangelog: true,
				changelogEntries,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);
				const entryHeadings = llmsFull
					.split("\n")
					.filter((line) => line.startsWith("### Entry "));

				expect(entryHeadings).toHaveLength(25);
				expect(llmsFull).toContain("Content 25");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should copy custom llms files when they exist in site path", async () => {
			const sitePath = makeTempDir("custom-llms-site");
			const output = makeTempDir("custom-llms-output");
			const customLlms = "# Custom llms.txt";
			const customLlmsFull = "# Custom llms-full.txt";
			fs.writeFileSync(`${sitePath}/README.md`, "# Site\n\nHome page.\n");
			fs.writeFileSync(`${sitePath}/llms.txt`, customLlms);
			fs.writeFileSync(`${sitePath}/llms-full.txt`, customLlmsFull);

			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					templatePath: "test/fixtures/template-example/",
				}),
			);
			await builder.build();

			expect(fs.readFileSync(`${output}/llms.txt`, "utf8")).toBe(customLlms);
			expect(fs.readFileSync(`${output}/llms-full.txt`, "utf8")).toBe(
				customLlmsFull,
			);
		});

		it("should ignore symbolic linked llms override files", async () => {
			const sitePath = makeTempDir("custom-llms-symlink-site");
			const output = makeTempDir("custom-llms-symlink-output");
			const outside = makeTempDir("custom-llms-symlink-source");
			const externalMarker = "symlink-override-should-not-be-read";
			fs.writeFileSync(`${sitePath}/README.md`, "# Site\n\nHome page.\n");
			fs.writeFileSync(`${outside}/source.txt`, externalMarker);
			fs.writeFileSync(`${outside}/source-full.txt`, externalMarker);
			fs.symlinkSync(`${outside}/source.txt`, `${sitePath}/llms.txt`);
			fs.symlinkSync(`${outside}/source-full.txt`, `${sitePath}/llms-full.txt`);

			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					templatePath: "test/fixtures/template-example/",
				}),
			);
			await builder.build();

			const llms = fs.readFileSync(`${output}/llms.txt`, "utf8");
			const llmsFull = fs.readFileSync(`${output}/llms-full.txt`, "utf8");
			expect(llms).toContain("# docula");
			expect(llmsFull).toContain("# docula");
			expect(llms).not.toContain(externalMarker);
			expect(llmsFull).not.toContain(externalMarker);
		});

		it("should skip llms generation when enableLlmsTxt is false", async () => {
			const options = new DoculaOptions();
			options.quiet = true;
			options.enableLlmsTxt = false;
			options.quiet = true;
			const builder = new DoculaBuilder(options);
			const output = makeTempDir("llms-disabled");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);
				expect(fs.existsSync(`${output}/llms.txt`)).toBe(false);
				expect(fs.existsSync(`${output}/llms-full.txt`)).toBe(false);
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should not include llms files in sitemap.xml", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("sitemap-no-llms");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output,
				openApiSpecs: [{ name: "API Reference", url: "/api/swagger.json" }],
				hasApi: true,
				hasChangelog: true,
				changelogEntries: [
					{
						title: "Test Entry",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "test-entry",
						content: "",
						generatedHtml: "",
						preview: "",
						urlPath: "/changelog/test-entry/index.html",
						lastModified: "2025-01-01",
					},
				],
				documents: [
					{
						title: "Doc",
						navTitle: "Doc",
						description: "",
						keywords: [],
						content: "# Doc",
						markdown: "# Doc",
						generatedHtml: "<h1>Doc</h1>",
						documentPath: "test/fixtures/changelog-site/docs/doc.md",
						urlPath: "/docs/doc/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
				templates: {
					home: "home.hbs",
					api: "api.hbs",
					changelog: "changelog.hbs",
				},
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildSiteMapPage(data);
				const sitemap = await fs.promises.readFile(
					`${output}/sitemap.xml`,
					"utf8",
				);
				expect(sitemap).not.toContain("llms.txt");
				expect(sitemap).not.toContain("llms-full.txt");
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});

		it("should include remote spec URL in llms-full.txt for multi-spec with remote URL", async () => {
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), { quiet: true }),
			);
			const output = makeTempDir("llms-remote-multi-spec");
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-api-site",
				templatePath: "test/fixtures/template-example",
				output,
				openApiSpecs: [
					{ name: "Local API", url: "/api/petstore/swagger.json" },
					{ name: "Remote API", url: "https://mockhttp.org/docs/json" },
				],
				hasApi: true,
			};

			await fs.promises.rm(output, { recursive: true, force: true });

			try {
				await builder.buildLlmsFiles(data);

				const llmsFull = await fs.promises.readFile(
					`${output}/llms-full.txt`,
					"utf8",
				);
				expect(llmsFull).toContain("### Local API");
				expect(llmsFull).toContain("### Remote API");
				expect(llmsFull).toContain(
					"OpenAPI Spec URL: https://mockhttp.org/docs/json",
				);
			} finally {
				await fs.promises.rm(output, { recursive: true, force: true });
			}
		});
	});
});
