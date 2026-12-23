import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
	getReleasesAsChangelogEntries,
	renderChangelogEntryPages,
} from "../src/builder-changelog.js";
import {
	generateSidebarItems,
	getDocuments,
	getSections,
} from "../src/builder-documents.js";
import {
	renderDocsHomePage,
	renderDocsPages,
	renderIndexPage,
} from "../src/builder-pages.js";
import { defaultSiteOptions } from "../src/site-options.js";
import { createTemplateRenderer } from "../src/template-engine.js";
import type {
	DoculaData,
	DoculaDocument,
	DoculaSiteOptions,
} from "../src/types.js";
import {
	getFileText,
	getSiteChangelogEntry,
	getSiteDocument,
	loadSiteFiles,
	makeSiteFiles,
	templateRenderer,
} from "./test-helpers.js";

const defaultPathFields = {
	baseUrl: "",
	docsPath: "docs",
	apiPath: "api",
	changelogPath: "changelog",
	docsUrl: "/docs",
	apiUrl: "/api",
	changelogUrl: "/changelog",
};

/**
 * Render the home page with a template that has only one value of the page.
 */
async function renderHomePageValue(
	name: "content" | "announcement",
	data: DoculaData,
): Promise<string> {
	const files = await renderIndexPage(
		createTemplateRenderer(new Map([["home.hbs", `{{{${name}}}}`]])),
		{ ...data, templates: { home: "home.hbs" } },
	);
	return getFileText(files, "index.html");
}

describe("DoculaBuilder - Documents", () => {
	const makeDoculaData = (): DoculaData => ({
		...defaultPathFields,
		siteUrl: "http://foo.com",
		siteTitle: "docula",
		siteDescription: "Beautiful Website for Your Projects",
	});

	describe("Docula Builder - Build Docs", () => {
		it("should build the docs pages", async () => {
			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",

				docPage: "docs.hbs",
			};
			data.hasDocuments = true;
			data.sections = [
				{
					name: "foo",
					path: "foo",
				},
			];
			data.documents = [
				{
					title: "Document title",
					navTitle: "Document",
					description: "Document description",
					keywords: [],
					content: "",
					markdown: "",
					generatedHtml: "",
					documentPath: "",
					urlPath: "/docs/document.html",
					isRoot: true,
					lastModified: "2025-01-01",
				},
			];

			const files = await renderDocsPages(
				templateRenderer("../docula/test/fixtures/template-example"),
				data,
			);
			expect(files.map((file) => file.path)).toEqual(["docs/document.html"]);
		});
		it("should get all the documents from the mega fixtures", () => {
			const doculaData: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
			};
			const documents = getDocuments(
				loadSiteFiles("../docula/test/fixtures/mega-page-site"),
				doculaData,
				defaultSiteOptions,
			);
			expect(documents.length).toBe(21);
			expect(documents.filter((document) => document.isRoot).length).toBe(3);
		});
	});

	describe("Docula Builder - Sections", () => {
		it("should merge sections based on what you find in options", () => {
			const options: DoculaSiteOptions = { ...defaultSiteOptions };
			options.sections = [
				{ name: "foo snizzle", path: "caching", order: 1 },
				{ name: "bar", path: "bar", order: 2 },
			];
			const file = { content: "# Page", lastModified: "2026-01-01" };

			const sections = getSections(
				new Map([
					["docs/api/page.md", file],
					["docs/caching/page.md", file],
				]),
				options,
			);

			expect(sections).toEqual([
				{ name: "foo snizzle", path: "caching", order: 1 },
				{ name: "Api", path: "api" },
			]);
		});
		it("should get all the sections from the mega fixtures", () => {
			const options: DoculaSiteOptions = { ...defaultSiteOptions };
			options.sections = [
				{ name: "Caching", path: "caching", order: 2 },
				{ name: "Compression", path: "compression", order: 1 },
			];
			const sections = getSections(
				loadSiteFiles("../docula/test/fixtures/mega-page-site"),
				options,
			);
			expect(sections.length).toBe(3);
			expect(sections[0].name).toBe("Compression");
			expect(sections[1].name).toBe("Caching");
			expect(sections[2].name).toBe("Storage Adapters");
			expect(sections[2].order).toBe(undefined);
		});
		it("should not include asset-only directories as sections", () => {
			const options: DoculaSiteOptions = { ...defaultSiteOptions };
			const sections = getSections(
				loadSiteFiles("../docula/test/fixtures/multi-page-site"),
				options,
			);
			const sectionPaths = sections.map((s) => s.path);
			expect(sectionPaths).not.toContain("images");
			expect(sectionPaths).not.toContain("assets");
		});
		it("should not include directories with only nested markdown as sections", () => {
			const options: DoculaSiteOptions = { ...defaultSiteOptions };
			const sections = getSections(
				loadSiteFiles("../docula/test/fixtures/multi-page-site"),
				options,
			);
			const sectionPaths = sections.map((s) => s.path);
			// guides/ only has nested/intro.md, no immediate markdown files
			expect(sectionPaths).not.toContain("guides");
		});
	});

	describe("Docula Builder - Generate Sidebar Items", () => {
		it("generateSidebarItems should return an empty array if sections and documents does not exist", () => {
			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};

			data.sections = undefined;
			data.documents = undefined;

			const sidebarItems = generateSidebarItems(data);
			expect(sidebarItems).toStrictEqual([]);
		});
		it("generateSidebarItems should sort sidebarItems children", () => {
			const fooChildren = { name: "foo", path: "foo", order: 1 };
			const barChildren = { name: "bar", path: "bar", order: 2 };
			const fooChildreNoOrder = { name: "foo", path: "foo" };
			const barChildrenNoOrder = { name: "bar", path: "bar" };

			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};

			data.sections = [
				{
					name: "foo",
					path: "foo",
					order: 2,
					children: [barChildren, fooChildren],
				},
			];

			const sidebarItems = generateSidebarItems(data);
			expect(sidebarItems[0].children).toStrictEqual([
				fooChildren,
				barChildren,
			]);

			data.sections = [
				{
					name: "foo",
					path: "foo",
					children: [barChildrenNoOrder, fooChildreNoOrder],
				},
			];
			const sidebarItemsNoOrder = generateSidebarItems(data);
			expect(sidebarItemsNoOrder[0].children).toStrictEqual([
				barChildrenNoOrder,
				fooChildreNoOrder,
			]);
		});
		it("generateSidebarItems should sort sidebarItems children with documents", () => {
			const fooChildren = { name: "foo", path: "foo", order: 1 };
			const barChildren = { name: "bar", path: "bar", order: 2 };
			const documentChildren = {
				name: "Document",
				path: "document",
				order: undefined,
			};
			const documents: DoculaDocument[] = [
				{
					title: "Document title",
					navTitle: "Document",
					description: "Document description",
					keywords: [],
					content: "",
					markdown: "",
					generatedHtml: "",
					documentPath: "",
					urlPath: "document",
					isRoot: false,
					section: "foo",
					lastModified: "2025-01-01",
				},
			];

			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};

			data.sections = [
				{
					name: "foo",
					path: "foo",
					order: 2,
					children: [barChildren, fooChildren],
				},
			];
			data.documents = documents;

			const sidebarItems = generateSidebarItems(data);
			expect(sidebarItems[0].children).toStrictEqual([
				fooChildren,
				barChildren,
				documentChildren,
			]);
		});
		it("generateSidebarItems should ignore a document if documentPath does not have a valid section", () => {
			const documents: DoculaDocument[] = [
				{
					title: "Document title",
					navTitle: "Document",
					description: "Document description",
					keywords: [],
					content: "",
					markdown: "",
					generatedHtml: "",
					documentPath: "docs/bar/document.html",
					urlPath: "document",
					isRoot: false,
					lastModified: "2025-01-01",
				},
			];

			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};

			data.sections = [
				{
					name: "foo",
					path: "foo",
					order: 2,
				},
			];
			data.documents = documents;

			const sidebarItems = generateSidebarItems(data);
			expect(sidebarItems[0].children).toBeUndefined();
		});
		it("generateSidebarItems should not duplicate children when called multiple times", () => {
			const documents: DoculaDocument[] = [
				{
					title: "Document title",
					navTitle: "Document",
					description: "Document description",
					keywords: [],
					content: "",
					markdown: "",
					generatedHtml: "",
					documentPath: "",
					urlPath: "document",
					isRoot: false,
					section: "foo",
					lastModified: "2025-01-01",
				},
			];

			const data = makeDoculaData();
			data.templates = {
				home: "home.hbs",
			};

			data.sections = [
				{
					name: "foo",
					path: "foo",
					order: 1,
				},
			];
			data.documents = documents;

			const firstResult = generateSidebarItems(data);
			expect(firstResult[0].children).toHaveLength(1);

			const secondResult = generateSidebarItems(data);
			expect(secondResult[0].children).toHaveLength(1);
		});
	});

	describe("Docula Builder - Document Parser", () => {
		it("should ignore files that are not Markdown", () => {
			const documents = getDocuments(
				makeSiteFiles({
					"docs/guide.md": "Text",
					"docs/guide.txt": "Text",
					"docs/api/logo.svg": "<svg/>",
				}),
				{ ...makeDoculaData(), sections: [{ name: "Api", path: "api" }] },
				defaultSiteOptions,
			);
			expect(documents.map((item) => item.documentPath)).toEqual([
				"docs/guide.md",
			]);
		});

		it("should not include TOC heading in generatedHtml for empty markdown", () => {
			const [parsedDocument] = getDocuments(
				new Map([
					[
						"docs/empty.md",
						{
							content: fs.readFileSync(
								"../docula/test/fixtures/empty.md",
								"utf8",
							),
							lastModified: "2026-01-01T00:00:00.000Z",
						},
					],
				]),
				makeDoculaData(),
				defaultSiteOptions,
			);
			expect(parsedDocument.generatedHtml).not.toContain("table-of-contents");
		});

		it("should render inline TOC when markdown already has a table of contents", () => {
			const [parsedDocument] = getDocuments(
				new Map([
					[
						"docs/has-toc.md",
						{
							content: fs.readFileSync(
								"../docula/test/fixtures/has-toc.md",
								"utf8",
							),
							lastModified: "2026-01-01T00:00:00.000Z",
						},
					],
				]),
				makeDoculaData(),
				defaultSiteOptions,
			);
			expect(parsedDocument.generatedHtml).toContain("table-of-contents");
			expect(parsedDocument.generatedHtml).toContain("#overview");
			expect(parsedDocument.generatedHtml).toContain("#details");
		});
	});

	describe("Build Readme Section", () => {
		it("should strip leading h1 from autoReadme content", async () => {
			const data = {
				...makeDoculaData(),
				readmeContent: "# My Title\n\nSome body content.",
			};

			const result = await renderHomePageValue("content", data);

			expect(result).not.toContain("<h1");
			expect(result).toContain("Some body content");
		});

		it("should not strip h1 when readmeContent is not set", async () => {
			const data = {
				...makeDoculaData(),
				readmeContent: undefined,
				siteReadmeContent: "# Site Title\n\nSite body content.",
			};

			const result = await renderHomePageValue("content", data);

			expect(result).toContain("<h1");
			expect(result).toContain("Site body content");
		});
	});

	describe("Build Announcement Section", () => {
		it("should show no README and no announcement when the site has none", async () => {
			const data = makeDoculaData();

			expect(await renderHomePageValue("content", data)).toBe("");
			expect(await renderHomePageValue("announcement", data)).toBe("");
		});

		it("should build the announcement section when announcement.md exists", async () => {
			const data = {
				...makeDoculaData(),
				announcementContent: "**Important:** This is an announcement!",
			};

			const result = await renderHomePageValue("announcement", data);

			expect(result).toContain("<strong>Important:</strong>");
			expect(result).toContain("This is an announcement!");
		});
	});

	describe("Docula Builder - OpenGraph Frontmatter Parsing", () => {
		it("should parse ogTitle, ogDescription, ogImage from frontmatter", () => {
			const doc = getSiteDocument(
				defaultSiteOptions,
				"../docula/test/fixtures/multi-page-site",
				"docs/opengraph-doc.md",
			);
			expect(doc.ogTitle).toBe("Custom OG Title");
			expect(doc.ogDescription).toBe("Custom OG Description");
			expect(doc.ogImage).toBe("https://example.com/custom-og.png");
		});

		it("should return undefined for og fields when not in frontmatter", () => {
			const doc = getSiteDocument(
				defaultSiteOptions,
				"../docula/test/fixtures/multi-page-site",
				"docs/front-matter.md",
			);
			expect(doc.ogTitle).toBeUndefined();
			expect(doc.ogDescription).toBeUndefined();
			expect(doc.ogImage).toBeUndefined();
		});
	});

	describe("Docula Builder - HTML Entity Handling in Code Blocks", () => {
		it("should produce correct HTML entities in generatedHtml for code blocks with generics", () => {
			const doc = getSiteDocument(
				defaultSiteOptions,
				"../docula/test/fixtures/multi-page-site",
				"docs/generics-doc.md",
			);
			expect(doc.generatedHtml).toContain("&#x3C;T>");
			expect(doc.generatedHtml).toContain("&#x3C;");
			expect(doc.generatedHtml).not.toMatch(/identity<T>/);
		});

		it("should build docs pages with generics in code blocks without he.decode", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				hasDocuments: true,
				sections: [],
				documents: getDocuments(
					loadSiteFiles("../docula/test/fixtures/multi-page-site"),
					makeDoculaData(),
					defaultSiteOptions,
				),
				templates: {
					home: "home.hbs",

					docPage: "docs.hbs",
				},
			};

			data.sidebarItems = generateSidebarItems(data);

			const content = getFileText(
				await renderDocsPages(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
				"docs/generics-doc/index.html",
			);

			expect(content).toContain("Generics Guide");
			expect(content).toContain("identity&#x3C;T>(");
		});

		it("should build changelog entry pages without he.decode", async () => {
			const generatedHtml =
				"<pre><code>function identity&lt;T&gt;(arg: T): T { return arg; }</code></pre>";
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				hasChangelog: true,
				changelogEntries: [
					{
						title: "Generics Support",
						date: "2025-03-01",
						formattedDate: "March 1, 2025",
						tag: "Added",
						tagClass: "added",
						slug: "generics-support",
						content:
							"```ts\nfunction identity<T>(arg: T): T { return arg; }\n```",
						generatedHtml,
						preview: "<p>Code example</p>",
						urlPath: "/changelog/generics-support/index.html",
						lastModified: "2025-01-01",
					},
				],
				templates: {
					home: "home.hbs",

					changelog: "changelog.hbs",
					changelogEntry: "changelog-entry.hbs",
				},
			};

			const entryPage = getFileText(
				await renderChangelogEntryPages(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
				"changelog/generics-support/index.html",
			);
			expect(entryPage).toContain("Generics Support");
			expect(entryPage).toContain("identity&lt;T&gt;(");
		});

		it("should handle non-ASCII characters without he.decode", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				hasDocuments: true,
				sections: [],
				documents: getDocuments(
					loadSiteFiles("../docula/test/fixtures/multi-page-site"),
					makeDoculaData(),
					defaultSiteOptions,
				),
				templates: {
					home: "home.hbs",

					docPage: "docs.hbs",
				},
			};

			data.sidebarItems = generateSidebarItems(data);

			const content = getFileText(
				await renderDocsPages(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
				"docs/generics-doc/index.html",
			);

			expect(content).toContain("Non-ASCII");
			expect(content).toContain("caf\u00E9");
			expect(content).toContain("na\u00EFve");
			expect(content).toContain("r\u00E9sum\u00E9");
			expect(content).toContain("\u00FCber");
			expect(content).toContain("stra\u00DFe");
			expect(content).toContain("\u00A9 2025");
		});
	});

	describe("Docula Builder - Docs Home Page", () => {
		it("should render first document as index.html when no README.md exists", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",

				hasDocuments: true,
				sections: [{ name: "getting-started", path: "getting-started" }],
				documents: getDocuments(
					loadSiteFiles("../docula/test/fixtures/multi-page-site"),
					{
						...defaultPathFields,
						siteUrl: "http://foo.com",
						siteTitle: "docula",
						siteDescription: "Beautiful Website for Your Projects",
					},
					defaultSiteOptions,
				),
				templates: {
					home: "home.hbs",
					docPage: "docs.hbs",
				},
			};
			const indexHtml = getFileText(
				await renderDocsHomePage(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
				"index.html",
			);
			expect(data.documents?.[0].urlPath).toBe("/docs/front-matter/index.html");
			expect(indexHtml).toContain(
				'<h2 id="beautiful-website-for-your-projects">',
			);
		});

		it("should throw error when no docPage template is provided", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",

				hasDocuments: true,
				documents: [],
				templates: {
					home: "home.hbs",
				},
			};

			await expect(
				renderDocsHomePage(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
			).rejects.toThrow("No docPage template found for docs home page");
		});

		it("should throw error when documents array is empty", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",

				hasDocuments: true,
				documents: [],
				templates: {
					home: "home.hbs",
					docPage: "docs.hbs",
				},
			};

			await expect(
				renderDocsHomePage(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
			).rejects.toThrow("No documents found for docs home page");
		});
	});

	describe("lastModified field", () => {
		it("should include lastModified in YYYY-MM-DD format for parseDocumentData", () => {
			const doc = getSiteDocument(
				defaultSiteOptions,
				"../docula/test/fixtures/multi-page-site",
				"docs/front-matter.md",
			);
			expect(doc.lastModified).toBeDefined();
			expect(doc.lastModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		});

		it("should include lastModified in YYYY-MM-DD format for parseChangelogEntry", () => {
			const entry = getSiteChangelogEntry(
				defaultSiteOptions,
				"../docula/test/fixtures/changelog-site",
				"2025-01-15-new-feature",
			);
			expect(entry.lastModified).toBeDefined();
			expect(entry.lastModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		});

		it("should include lastModified from release date for GitHub release changelog entries", () => {
			const release = {
				tag_name: "v1.0.0",
				name: "Release 1.0.0",
				body: "Release notes",
				published_at: "2025-06-15T00:00:00Z",
				prerelease: false,
				draft: false,
			};
			const entries = getReleasesAsChangelogEntries(
				[release],
				defaultSiteOptions,
			);
			expect(entries[0].lastModified).toBe("2025-06-15");
		});
	});

	describe("Docula Builder - Configurable docs path", () => {
		it("should use custom docsPath for document urlPaths", () => {
			const options = { ...defaultSiteOptions, docsPath: "guide" };
			const doc = getSiteDocument(
				options,
				"../docula/test/fixtures/multi-page-site",
				"docs/front-matter.md",
			);
			expect(doc.urlPath).toContain("/guide/");
			expect(doc.urlPath).not.toContain("/docs/");
		});

		it("should place docs at root when docsPath is empty", () => {
			const options = { ...defaultSiteOptions, docsPath: "" };
			const doc = getSiteDocument(
				options,
				"../docula/test/fixtures/multi-page-site",
				"docs/front-matter.md",
			);
			expect(doc.urlPath).toMatch(/^\/front-matter\//);
			expect(doc.urlPath).not.toContain("/docs/");
		});

		it("should build docs pages at output root when docsPath is empty", async () => {
			const options = { ...defaultSiteOptions, docsPath: "" };
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://example.com",
				siteTitle: "Test",
				siteDescription: "Test Description",
				docsPath: "",
				docsUrl: "/",
				templates: { home: "home.hbs", docPage: "docs.hbs" },
				documents: getDocuments(
					loadSiteFiles("../docula/test/fixtures/multi-page-site"),
					{
						...defaultPathFields,
						siteUrl: "http://example.com",
						siteTitle: "Test",
						siteDescription: "Test Description",
					},
					options,
				),
			};

			const files = await renderDocsPages(
				templateRenderer("../docula/test/fixtures/template-example"),
				data,
			);
			// Files should be at output root, not under output/docs/
			const paths = files.map((file) => file.path);
			expect(paths).toContain("front-matter/index.html");
			expect(paths.filter((item) => item.startsWith("docs/"))).toEqual([]);
		});
	});

	describe("Docula Builder - Pages without templates or sidebar items", () => {
		it("renderIndexPage throws when templates are missing", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://example.com",
				siteTitle: "Test",
				siteDescription: "Test Description",
			};
			await expect(
				renderIndexPage(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
			).rejects.toThrow("No templates found");
		});

		it("renderDocsHomePage generates sidebar items when none are provided", async () => {
			const options = defaultSiteOptions;
			const documents = getDocuments(
				loadSiteFiles("../docula/test/fixtures/multi-page-site"),
				{
					...defaultPathFields,
					siteUrl: "http://example.com",
					siteTitle: "Test",
					siteDescription: "Test Description",
				},
				options,
			);
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://example.com",
				siteTitle: "Test",
				siteDescription: "Test Description",
				templates: { home: "home.hbs", docPage: "docs.hbs" },
				documents,
			};
			expect(data.sidebarItems).toBeUndefined();

			await renderDocsHomePage(
				templateRenderer("../docula/test/fixtures/template-example"),
				data,
			);

			expect(data.sidebarItems).toContainEqual(
				expect.objectContaining({ name: "Generics Guide" }),
			);
		});

		it("renderDocsHomePage reuses existing sidebar items when already present", async () => {
			const options = defaultSiteOptions;
			const documents = getDocuments(
				loadSiteFiles("../docula/test/fixtures/multi-page-site"),
				{
					...defaultPathFields,
					siteUrl: "http://example.com",
					siteTitle: "Test",
					siteDescription: "Test Description",
				},
				options,
			);
			const existingSidebar = [{ name: "Preset", path: "preset", order: 0 }];
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://example.com",
				siteTitle: "Test",
				siteDescription: "Test Description",
				templates: { home: "home.hbs", docPage: "docs.hbs" },
				documents,
				sidebarItems: existingSidebar,
			};

			await renderDocsHomePage(
				templateRenderer("../docula/test/fixtures/template-example"),
				data,
			);

			// Existing sidebar must be left untouched (false side of !sidebarItems).
			expect(data.sidebarItems).toBe(existingSidebar);
		});

		it("renderDocsPages throws when templates are missing", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://example.com",
				siteTitle: "Test",
				siteDescription: "Test Description",
				documents: [],
			};
			await expect(
				renderDocsPages(
					templateRenderer("../docula/test/fixtures/template-example"),
					data,
				),
			).rejects.toThrow("No templates found");
		});
	});
});
