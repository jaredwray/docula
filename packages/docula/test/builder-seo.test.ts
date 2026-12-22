import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder, type DoculaData } from "../src/builder.js";
import { renderIndexPage } from "../src/builder-pages.js";
import {
	renderFeedPage,
	renderRobotsPage,
	renderSiteMapPage,
	resolveJsonLd,
	resolveOpenGraphData,
} from "../src/builder-seo.js";
import { DoculaOptions } from "../src/options.js";
import {
	cleanupAfterEachBuildOnly,
	cloneFixture,
	getFileText,
	makeTempDir,
	setupGithubMock,
	templateRenderer,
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

describe("DoculaBuilder - SEO", () => {
	function makeDoculaData(): DoculaData {
		return {
			...defaultPathFields,
			siteUrl: "http://foo.com",
			siteTitle: "docula",
			siteDescription: "Beautiful Website for Your Projects",
			sitePath: "test/fixtures/single-page-site",
			templatePath: "test/fixtures/template-example",
			output: "",
		};
	}

	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	describe("Docula Builder - Build Robots and Sitemap", () => {
		it("should build the robots.txt (/robots.txt)", () => {
			expect(renderRobotsPage(makeDoculaData())).toEqual([
				{ path: "robots.txt", content: "User-agent: *\nDisallow:" },
			]);
		});
		it("should copy the robots.txt (/robots.txt)", async () => {
			const sitePath = cloneFixture("test/fixtures/multi-page-site");
			const output = makeTempDir("robots-test-copy");
			const builder = new DoculaBuilder(
				Object.assign(new DoculaOptions(), {
					quiet: true,
					sitePath,
					output,
					templatePath: "test/fixtures/template-example/",
				}),
			);

			await builder.build();

			expect(fs.readFileSync(`${output}/robots.txt`, "utf8")).toBe(
				"User-agent: *\nDisallow: /meow",
			);
		});
		it("should build the sitemap.xml (/sitemap.xml)", () => {
			const data = makeDoculaData();

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com</loc>");
		});
		it("should include /feed.xml in sitemap when documents exist", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "Guide description",
						keywords: [],
						content: "Guide description",
						markdown: "# Guide\n\nGuide description",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/feed.xml</loc>");
		});
	});

	describe("Docula Builder - Build Feed", () => {
		it("should build the feed.xml (/feed.xml) for documentation pages", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula & docs",
				siteDescription: "Beautiful <docs> & updates",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: 'Guide & "Tips"',
						description: "Guide summary",
						keywords: [],
						content: "Guide summary",
						markdown: "# Guide\n\nGuide summary",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			const lastBuildDateMatch = feed.match(
				/<lastBuildDate>([^<]+)<\/lastBuildDate>/,
			);
			expect(feed).toContain('<rss version="2.0"');
			expect(feed).toContain("<title>docula &amp; docs</title>");
			expect(feed).toContain(
				"<description>Beautiful &lt;docs&gt; &amp; updates</description>",
			);
			expect(feed).toContain("<link>http://foo.com/</link>");
			expect(lastBuildDateMatch).not.toBeNull();
			expect(
				Number.isNaN(new Date(lastBuildDateMatch?.[1] ?? "").getTime()),
			).toBe(false);
			expect(feed).toContain(
				'<atom:link href="http://foo.com/feed.xml" rel="self" type="application/rss+xml" />',
			);
			expect(feed).toContain("<title>Guide &amp; &quot;Tips&quot;</title>");
			expect(feed).toContain("<link>http://foo.com/docs/guide/</link>");
			expect(feed).toContain(
				'<guid isPermaLink="true">http://foo.com/docs/guide/</guid>',
			);
			expect(feed).toContain("<description>Guide summary</description>");
		});

		it("should use a markdown excerpt when document description is empty", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "",
						keywords: [],
						content:
							"---\ntitle: Guide\n---\n\n# Guide\n\nThis **guide** includes [links](http://foo.com), `code`, and more text for excerpt generation.",
						markdown:
							"# Guide\n\nThis **guide** includes [links](http://foo.com), `code`, and more text for excerpt generation.",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			expect(feed).toContain(
				"<description>This guide includes links, code, and more text for excerpt generation.</description>",
			);
		});

		it("should not include generated table of contents text in feed excerpts", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "",
						keywords: [],
						content:
							"---\ntitle: Guide\n---\n\n# Guide\n\nIntro paragraph.\n\n## Install\n\nInstall details.\n\n## Usage\n\nUsage details.",
						markdown:
							"Intro paragraph.\n\n## Table of Contents\n\n- [Install](#install)\n- [Usage](#usage)\n\n## Install\n\nInstall details.\n\n## Usage\n\nUsage details.",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			expect(feed).toContain(
				"<description>Intro paragraph. Install details. Usage details.</description>",
			);
			expect(feed).not.toContain("Table of Contents");
		});

		it("should preserve hyphenated words in feed excerpts", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "",
						keywords: [],
						content:
							"---\ntitle: Guide\n---\n\n# Guide\n\nA pre-release state-of-the-art guide.\n\n- First item\n- Second item",
						markdown:
							"# Guide\n\nA pre-release state-of-the-art guide.\n\n- First item\n- Second item",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			expect(feed).toContain(
				"<description>A pre-release state-of-the-art guide. First item Second item</description>",
			);
		});

		it("should preserve intro content when markdown starts with a thematic break", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/multi-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				documents: [
					{
						title: "Guide",
						navTitle: "Guide",
						description: "",
						keywords: [],
						content:
							"# Guide\n\n---\n\nIntro content should stay.\n\n---\n\nMore content after the break.",
						markdown:
							"---\n\nIntro content should stay.\n\n---\n\nMore content after the break.",
						generatedHtml: "<h1>Guide</h1>",
						documentPath: "test/fixtures/multi-page-site/docs/guide.md",
						urlPath: "/docs/guide/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			expect(feed).toContain(
				"<description>Intro content should stay. More content after the break.</description>",
			);
		});

		it("should not build feed.xml when no documents exist", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
			};

			expect(renderFeedPage(data)).toEqual([]);
		});

		it("should not include api or changelog urls in feed.xml", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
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
						description: "Doc description",
						keywords: [],
						content: "# Doc",
						markdown: "# Doc\n\nDoc description",
						generatedHtml: "<h1>Doc</h1>",
						documentPath: "test/fixtures/changelog-site/docs/doc.md",
						urlPath: "/docs/doc/index.html",
						isRoot: true,
						lastModified: "2025-01-01",
					},
				],
			};

			const feed = getFileText(renderFeedPage(data), "feed.xml");
			expect(feed).toContain("<link>http://foo.com/docs/doc/</link>");
			expect(feed).not.toContain("http://foo.com/api");
			expect(feed).not.toContain("http://foo.com/changelog");
		});
	});

	describe("Docula Builder - Build Index", () => {
		it("should build the index.html (/index.html)", async () => {
			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};
			data.sitePath = "site";
			data.templatePath = "test/fixtures/template-example";

			const index = getFileText(
				await renderIndexPage(templateRenderer(data.templatePath), data),
				"index.html",
			);
			expect(index).toContain("<title>docula</title>");
		});

		it("should render readmeMetadata description and keywords meta tags", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Site fallback description",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "templates/modern",
				output: "",
				templates: { home: "home.hbs" },
				readmeMetadata: {
					description: "Enriched README description",
					keywords: ["alpha", "beta"],
					ogTitle: "Enriched README title",
					ogDescription: "Enriched README description",
				},
			};

			const index = getFileText(
				await renderIndexPage(templateRenderer(data.templatePath), data),
				"index.html",
			);
			expect(index).toContain(
				'<meta name="description" content="Enriched README description">',
			);
			expect(index).toContain('<meta name="keywords" content="alpha, beta">');
		});

		it("should fall back to siteDescription when readmeMetadata is not set", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Site fallback description",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "templates/modern",
				output: "",
				templates: { home: "home.hbs" },
			};

			const index = getFileText(
				await renderIndexPage(templateRenderer(data.templatePath), data),
				"index.html",
			);
			expect(index).toContain(
				'<meta name="description" content="Site fallback description">',
			);
			expect(index).not.toContain('<meta name="keywords"');
		});
	});

	describe("Docula Builder - resolveOpenGraphData", () => {
		it("should return empty object when openGraph is not configured", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
			};
			expect(resolveOpenGraphData(data, "/")).toEqual({});
		});

		it("should return resolved OG data with site defaults", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {},
			};
			const result = resolveOpenGraphData(data, "/");
			expect(result.ogTitle).toBe("Test Site");
			expect(result.ogDescription).toBe("Test Description");
			expect(result.ogUrl).toBe("https://example.com/");
			expect(result.ogType).toBe("website");
			expect(result.ogSiteName).toBe("Test Site");
			expect(result.ogTwitterCard).toBe("summary");
			expect(result.ogImage).toBeUndefined();
		});

		it("should use openGraph config values over site defaults", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {
					title: "OG Title",
					description: "OG Desc",
					image: "https://example.com/og.png",
					type: "article",
					siteName: "OG Site",
					twitterCard: "summary_large_image",
				},
			};
			const result = resolveOpenGraphData(data, "/");
			expect(result.ogTitle).toBe("OG Site - OG Title");
			expect(result.ogDescription).toBe("OG Desc");
			expect(result.ogImage).toBe("https://example.com/og.png");
			expect(result.ogUrl).toBe("https://example.com/");
			expect(result.ogType).toBe("article");
			expect(result.ogSiteName).toBe("OG Site");
			expect(result.ogTwitterCard).toBe("summary_large_image");
		});

		it("should use document-level ogTitle/ogDescription/ogImage over site openGraph", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {
					title: "Site OG Title",
					description: "Site OG Desc",
					image: "https://example.com/site-og.png",
				},
			};
			const pageData = {
				ogTitle: "Page OG Title",
				ogDescription: "Page OG Desc",
				ogImage: "https://example.com/page-og.png",
			};
			const result = resolveOpenGraphData(data, "/docs/test/", pageData);
			expect(result.ogTitle).toBe("Test Site - Page OG Title");
			expect(result.ogDescription).toBe("Page OG Desc");
			expect(result.ogImage).toBe("https://example.com/page-og.png");
			expect(result.ogUrl).toBe("https://example.com/docs/test/");
		});

		it("should fall back to page title/description when openGraph config fields are not set", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {},
			};
			const pageData = {
				title: "Page Title",
				description: "Page Description",
			};
			const result = resolveOpenGraphData(data, "/docs/page/", pageData);
			expect(result.ogTitle).toBe("Test Site - Page Title");
			expect(result.ogDescription).toBe("Page Description");
		});

		it("should use previewImage as fallback for ogImage", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {},
			};
			const pageData = {
				previewImage: "https://example.com/preview.png",
			};
			const result = resolveOpenGraphData(data, "/changelog/entry/", pageData);
			expect(result.ogImage).toBe("https://example.com/preview.png");
			expect(result.ogTwitterCard).toBe("summary_large_image");
		});

		it("should use preview as fallback for ogDescription (changelog entries)", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {},
			};
			const pageData = {
				preview: "Changelog entry preview text",
			};
			const result = resolveOpenGraphData(data, "/changelog/entry/", pageData);
			expect(result.ogDescription).toBe("Changelog entry preview text");
		});

		it("should construct ogUrl from siteUrl, baseUrl, and pageUrl", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				baseUrl: "/docs",
				openGraph: {},
			};
			const result = resolveOpenGraphData(data, "/api/");
			expect(result.ogUrl).toBe("https://example.com/docs/api/");
		});

		it("should use ogSiteName as prefix when openGraph.siteName is set", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "https://example.com",
				siteTitle: "Test Site",
				siteDescription: "Test Description",
				sitePath: "",
				templatePath: "",
				output: "",
				openGraph: {
					siteName: "Brand",
				},
			};
			const pageData = {
				title: "Guide",
			};
			const result = resolveOpenGraphData(data, "/docs/guide/", pageData);
			expect(result.ogTitle).toBe("Brand - Guide");
		});
	});

	describe("Docula Builder - resolveJsonLd", () => {
		const baseData: DoculaData = {
			...defaultPathFields,
			siteUrl: "https://example.com",
			siteTitle: "Test Site",
			siteDescription: "Test Description",
			sitePath: "",
			templatePath: "",
			output: "",
		};

		it("should generate WebSite schema for home page", () => {
			const result = resolveJsonLd("home", baseData, "/");
			expect(result).toContain('<script type="application/ld+json">');
			expect(result).toContain("</script>");
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json["@context"]).toBe("https://schema.org");
			expect(json["@type"]).toBe("WebSite");
			expect(json.name).toBe("Test Site");
			expect(json.description).toBe("Test Description");
			expect(json.url).toBe("https://example.com/");
		});

		it("should generate TechArticle schema for docs page", () => {
			const pageData = {
				title: "Getting Started",
				description: "Learn how to use the tool",
				lastModified: "2024-01-15",
				keywords: ["docs", "tutorial"],
			};
			const result = resolveJsonLd(
				"docs",
				baseData,
				"/docs/getting-started/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json["@type"]).toBe("TechArticle");
			expect(json.headline).toBe("Getting Started");
			expect(json.description).toBe("Learn how to use the tool");
			expect(json.dateModified).toBe("2024-01-15");
			expect(json.keywords).toEqual(["docs", "tutorial"]);
			expect(json.url).toBe("https://example.com/docs/getting-started/");
			expect(json.publisher).toEqual({
				"@type": "Organization",
				name: "Test Site",
			});
		});

		it("should generate TechArticle without dateModified when lastModified is missing", () => {
			const pageData = {
				title: "Page",
				description: "Desc",
			};
			const result = resolveJsonLd("docs", baseData, "/docs/page/", pageData);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.dateModified).toBeUndefined();
			expect(json.keywords).toBeUndefined();
		});

		it("should fall back to site defaults for docs without page data", () => {
			const result = resolveJsonLd("docs", baseData, "/docs/page/");
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.headline).toBe("Test Site");
			expect(json.description).toBe("Test Description");
		});

		it("should generate WebPage schema for api page", () => {
			const result = resolveJsonLd("api", baseData, "/api/");
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json["@type"]).toBe("WebPage");
			expect(json.name).toBe("API Reference - Test Site");
			expect(json.description).toBe("API Reference for Test Site");
			expect(json.url).toBe("https://example.com/api/");
		});

		it("should generate CollectionPage schema for changelog page", () => {
			const result = resolveJsonLd("changelog", baseData, "/changelog/");
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json["@type"]).toBe("CollectionPage");
			expect(json.name).toBe("Test Site Changelog");
			expect(json.description).toBe("Changelog for Test Site");
			expect(json.url).toBe("https://example.com/changelog/");
		});

		it("should generate BlogPosting schema for changelog entry", () => {
			const pageData = {
				title: "v2.0 Release",
				date: "2024-03-01",
				preview: "Major release with new features",
				previewImage: "https://example.com/v2.png",
			};
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/v2-release/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json["@type"]).toBe("BlogPosting");
			expect(json.headline).toBe("v2.0 Release");
			expect(json.description).toBe("Major release with new features");
			expect(json.datePublished).toBe("2024-03-01");
			expect(json.image).toBe("https://example.com/v2.png");
			expect(json.url).toBe("https://example.com/changelog/v2-release/");
			expect(json.publisher).toEqual({
				"@type": "Organization",
				name: "Test Site",
			});
		});

		it("should generate BlogPosting without optional fields when missing", () => {
			const pageData = {
				title: "Update",
			};
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/update/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.datePublished).toBeUndefined();
			expect(json.image).toBeUndefined();
		});

		it("should prefer description over preview for changelog-entry schema", () => {
			const pageData = {
				title: "v3.0 Release",
				date: "2024-05-01",
				description: "SEO optimized description",
				preview: "Raw preview content",
			};
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/v3/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.description).toBe("SEO optimized description");
		});

		it("should include keywords in changelog-entry BlogPosting schema", () => {
			const pageData = {
				title: "v3.0 Release",
				keywords: ["release", "changelog"],
			};
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/v3/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.keywords).toEqual(["release", "changelog"]);
		});

		it("should omit keywords from changelog-entry when not provided", () => {
			const pageData = {
				title: "v3.0 Release",
			};
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/v3/",
				pageData,
			);
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.keywords).toBeUndefined();
		});

		it("should respect baseUrl in generated URLs", () => {
			const dataWithBase = { ...baseData, baseUrl: "/project" };
			const result = resolveJsonLd("home", dataWithBase, "/");
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.url).toBe("https://example.com/project/");
		});

		it("should return empty string for changelog-entry with no title", () => {
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/entry/",
			);
			expect(result).toBe("");
		});

		it("should return empty string for changelog-entry with empty title", () => {
			const result = resolveJsonLd(
				"changelog-entry",
				baseData,
				"/changelog/entry/",
				{ title: "" },
			);
			expect(result).toBe("");
		});

		it("should properly escape special characters in JSON", () => {
			const dataWithSpecialChars = {
				...baseData,
				siteTitle: 'Test "Site" <br>',
				siteDescription: "Description with 'quotes' & ampersands",
			};
			const result = resolveJsonLd("home", dataWithSpecialChars, "/");
			// Should not throw when parsing
			const json = JSON.parse(
				result
					.replace('<script type="application/ld+json">\n', "")
					.replace("\n</script>", ""),
			);
			expect(json.name).toBe('Test "Site" <br>');
			expect(json.description).toBe("Description with 'quotes' & ampersands");
		});
	});
});
