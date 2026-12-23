import fs from "node:fs";
import { CacheableNet } from "@cacheable/net";
import { Hashery } from "hashery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder, type DoculaData } from "../src/builder.js";
import {
	getChangelogEntries,
	getReleasesAsChangelogEntries,
	renderChangelogEntryPages,
	renderChangelogFeedJson,
	renderChangelogLatestFeedJson,
	renderChangelogPage,
} from "../src/builder-changelog.js";
import { renderSiteMapPage } from "../src/builder-seo.js";
import { DoculaOptions } from "../src/options.js";
import { loadSiteFiles } from "../src/site-loader.js";
import { selectTemplates } from "../src/template-files.js";
import { loadTemplateFiles } from "../src/template-loader.js";
import githubMockContributors from "./fixtures/data-mocks/github-contributors.json";
import githubMockReleases from "./fixtures/data-mocks/github-releases.json";
import {
	cleanupAfterEachBuildOnly,
	cloneFixture,
	getFileText,
	getSiteChangelogEntry,
	makeTempDir,
	setupGithubMock,
	templateRenderer,
} from "./test-helpers.js";

const _testHash = new Hashery();

function _getConsole(builder: DoculaBuilder) {
	// biome-ignore lint/suspicious/noExplicitAny: access internal console for testing
	return (builder as any)._console;
}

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

/**
 * Give the changelog entry of one GitHub release.
 */
function getReleaseEntry(release: Record<string, unknown>) {
	const [entry] = getReleasesAsChangelogEntries([release], new DoculaOptions());
	return entry;
}

/**
 * Give the preview that a changelog entry has for this Markdown text.
 */
function getPreview(markdown: string): string {
	return getReleaseEntry({ tag_name: "v1.0.0", body: markdown }).preview;
}

describe("DoculaBuilder - Changelog", () => {
	const _doculaData: DoculaData = {
		...defaultPathFields,
		siteUrl: "http://foo.com",
		siteTitle: "docula",
		siteDescription: "Beautiful Website for Your Projects",
		sitePath: "test/fixtures/single-page-site",
		templatePath: "test/fixtures/template-example",
		output: makeTempDir("sitemap-test"),
	};

	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
		// Reinforce the GitHub mock against the `CacheableNet` instance resolved
		// by this test file's mocked module graph. `setupGithubMock` patches the
		// copy imported inside test-helpers, which does not always resolve to the
		// same mocked module that `src/github.ts` consumes, so release-driven
		// builds would otherwise see an empty response.
		// biome-ignore lint/suspicious/noExplicitAny: test mock assignment
		(CacheableNet.prototype.get as any) = vi.fn(async (url: string) => {
			if (url.endsWith("releases")) {
				return { data: githubMockReleases };
			}
			if (url.endsWith("contributors")) {
				return { data: githubMockContributors };
			}
			return { data: {} };
		});
	});

	describe("Docula Builder - Changelog", () => {
		it("should return empty array when changelog directory does not exist", () => {
			const entries = getChangelogEntries(
				loadSiteFiles("test/fixtures/single-page-site"),
				new DoculaOptions(),
			);
			expect(entries).toStrictEqual([]);
		});

		it("should get changelog entries from changelog directory", () => {
			const entries = getChangelogEntries(
				loadSiteFiles("test/fixtures/changelog-site"),
				new DoculaOptions(),
			);
			expect(entries.length).toBe(6);
			// Should be sorted by date descending, invalid dates last
			expect(entries[0].title).toBe("SEO Enhanced Entry");
			expect(entries[0].date).toBe("2025-04-01");
			expect(entries[1].title).toBe("Critical Bug Fix");
			expect(entries[1].date).toBe("2025-02-01");
			expect(entries[1].tag).toBe("Fixed");
			expect(entries[1].slug).toBe("2025-02-01-bug-fix");
			expect(entries[2].title).toBe("New Feature Released");
			expect(entries[3].title).toBe("Performance Improvements");
			// Invalid dates should be at the end
			const lastTwo = entries.slice(4).map((e) => e.title);
			expect(lastTwo).toContain("String Date Entry");
			expect(lastTwo).toContain("No Date Entry");
		});

		it("should include mdx changelog files and ignore non-markdown files", async () => {
			const sitePath = makeTempDir("changelog-mixed-files");
			const changelogPath = `${sitePath}/changelog`;
			await fs.promises.mkdir(`${changelogPath}/nested`, { recursive: true });
			await fs.promises.writeFile(
				`${changelogPath}/2026-03-02-mdx-entry.mdx`,
				[
					"---",
					"title: MDX Entry",
					"date: 2026-03-02",
					"---",
					"",
					"Hello from MDX.",
				].join("\n"),
				"utf8",
			);
			await fs.promises.writeFile(
				`${changelogPath}/notes.txt`,
				"not a changelog entry",
				"utf8",
			);
			await fs.promises.writeFile(
				`${changelogPath}/nested/ignore.md`,
				"---\ntitle: nested\n---\n",
				"utf8",
			);

			const entries = getChangelogEntries(
				loadSiteFiles(sitePath),
				new DoculaOptions(),
			);
			expect(entries.length).toBe(1);
			expect(entries[0].title).toBe("MDX Entry");
			expect(entries[0].slug).toBe("2026-03-02-mdx-entry");
		});

		it("should exclude changelog entries with draft: true in front matter", () => {
			const entries = getChangelogEntries(
				loadSiteFiles("test/fixtures/changelog-site"),
				new DoculaOptions(),
			);
			const slugs = entries.map((e) => e.slug);
			expect(slugs).not.toContain("2025-03-01-draft-entry");
			expect(entries.length).toBe(6);
		});

		it("should set draft to false when not specified in front matter", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2025-01-15-new-feature",
			);
			expect(entry.draft).toBe(false);
		});

		it("should parse a changelog entry correctly", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2025-01-15-new-feature",
			);
			expect(entry.title).toBe("New Feature Released");
			expect(entry.date).toBe("2025-01-15");
			expect(entry.tag).toBe("Added");
			expect(entry.tagClass).toBe("added");
			expect(entry.slug).toBe("2025-01-15-new-feature");
			expect(entry.urlPath).toBe(
				"/changelog/2025-01-15-new-feature/index.html",
			);
			expect(entry.generatedHtml).toContain("Feature A");
		});

		it("should handle string dates in changelog entries", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2024-11-01-string-date",
			);
			expect(entry.title).toBe("String Date Entry");
			expect(entry.date).toBe("Q1 2025");
			expect(entry.slug).toBe("2024-11-01-string-date");
		});

		it("should parse SEO frontmatter fields from changelog entry", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2025-04-01-seo-entry",
			);
			expect(entry.description).toBe(
				"A changelog entry with full SEO metadata",
			);
			expect(entry.keywords).toEqual(["seo", "metadata"]);
			expect(entry.ogTitle).toBe("OG Title for SEO Entry");
			expect(entry.ogDescription).toBe("OG Description for SEO Entry");
		});

		it("should have undefined SEO fields when not in frontmatter", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2025-01-15-new-feature",
			);
			expect(entry.description).toBeUndefined();
			expect(entry.keywords).toBeUndefined();
			expect(entry.ogTitle).toBeUndefined();
			expect(entry.ogDescription).toBeUndefined();
		});

		it("should fall back to filename title when changelog entry has no front matter", () => {
			const [entry] = getChangelogEntries(
				new Map([
					[
						"changelog/2026-03-02-missing-fields.md",
						{
							content: "No front matter here.",
							lastModified: "2026-03-02T00:00:00.000Z",
						},
					],
				]),
				new DoculaOptions(),
			);
			expect(entry.title).toBe("2026-03-02-missing-fields");
			expect(entry.date).toBe("");
			expect(entry.formattedDate).toBe("");
			expect(entry.slug).toBe("2026-03-02-missing-fields");
			expect(entry.urlPath).toBe(
				"/changelog/2026-03-02-missing-fields/index.html",
			);
		});

		it("should build changelog listing page", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				changelogEntries: [
					{
						title: "Test Entry",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						tag: "Added",
						tagClass: "added",
						slug: "test-entry",
						content: "Test content",
						generatedHtml: "<p>Test content</p>",
						preview: "<p>Test content</p>",
						urlPath: "/changelog/test-entry/index.html",
						lastModified: "2025-01-01",
					},
				],
				templates: {
					home: "home.hbs",

					changelog: "changelog.hbs",
					changelogEntry: "changelog-entry.hbs",
				},
			};

			const changelog = getFileText(
				await renderChangelogPage(
					templateRenderer(data.templatePath),
					new DoculaOptions(),
					data,
				),
				"changelog/index.html",
			);
			expect(changelog).toContain("<title>docula Changelog</title>");
			expect(changelog).toContain("Test Entry");
			expect(changelog).toContain("Added");
		});

		it("should build changelog entry pages", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				changelogEntries: [
					{
						title: "Test Entry",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						tag: "Added",
						tagClass: "added",
						slug: "test-entry",
						content: "Test content",
						generatedHtml: "<p>Test content</p>",
						preview: "<p>Test content</p>",
						urlPath: "/changelog/test-entry/index.html",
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
					templateRenderer(data.templatePath),
					data,
				),
				"changelog/test-entry/index.html",
			);
			expect(entryPage).toContain("<title>docula - Test Entry</title>");
			expect(entryPage).toContain("Test content");
		});

		it("should not build changelog page when hasChangelog is false", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: false,
				changelogEntries: [],
				templates: { home: "home.hbs", changelog: "changelog.hbs" },
			};

			expect(
				await renderChangelogPage(
					templateRenderer(data.templatePath),
					new DoculaOptions(),
					data,
				),
			).toEqual([]);
		});

		it("should not build changelog entry pages when no entries exist", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				templates: {
					home: "home.hbs",
					changelogEntry: "changelog-entry.hbs",
				},
			};

			expect(
				await renderChangelogEntryPages(
					templateRenderer(data.templatePath),
					data,
				),
			).toEqual([]);
		});

		it("should include /changelog in sitemap when changelog exists", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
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
				templates: {
					home: "home.hbs",

					changelog: "changelog.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/changelog</loc>");
			expect(sitemap).toContain(
				"<loc>http://foo.com/changelog/test-entry</loc>",
			);
		});

		it("should include /changelog in sitemap with no changelog entry list", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				templates: {
					home: "home.hbs",
					changelog: "changelog.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/changelog</loc>");
		});

		it("should not include /changelog in sitemap when changelog does not exist", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/single-page-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: false,
				templates: {
					home: "home.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).not.toContain("<loc>http://foo.com/changelog</loc>");
		});

		it("should get changelog template when hasChangelog is true", () => {
			const templateData = selectTemplates(
				loadTemplateFiles("test/fixtures/template-example/"),
				false,
				true,
			);
			expect(templateData.changelog).toBe("changelog.hbs");
			expect(templateData.changelogEntry).toBe("changelog-entry.hbs");
		});

		it("should not get changelog template when hasChangelog is false", () => {
			const templateData = selectTemplates(
				loadTemplateFiles("test/fixtures/template-example/"),
				false,
				false,
			);
			expect(templateData.changelog).toBeUndefined();
			expect(templateData.changelogEntry).toBeUndefined();
		});

		it("should build with changelog", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-changelog-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.quiet = true;
			const builder = new DoculaBuilder(options);
			builder.console.quiet = false;
			const consoleLog = console.log;
			let consoleMessage = "";
			console.log = (message) => {
				consoleMessage = message as string;
			};

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
				expect(
					fs.existsSync(
						`${options.output}/changelog/2025-01-15-new-feature/index.html`,
					),
				).toBe(true);
				expect(
					fs.existsSync(
						`${options.output}/changelog/2025-02-01-bug-fix/index.html`,
					),
				).toBe(true);
				expect(
					fs.existsSync(
						`${options.output}/changelog/2024-12-20-improvements/index.html`,
					),
				).toBe(true);
			} finally {
				await fs.promises.rm(builder.options.output, {
					recursive: true,
				});
			}

			expect(consoleMessage).toContain("Build");

			console.log = consoleLog;
		});

		it("should generate preview from markdown content", () => {
			const entry = getSiteChangelogEntry(
				new DoculaOptions(),
				"test/fixtures/changelog-site",
				"2025-01-15-new-feature",
			);
			expect(entry.preview).toContain("<li>Feature A is now available</li>");
		});

		it("should strip markdown headings from preview", () => {
			const markdown =
				"## What's Changed\n\nSome great new features were added to the project.";
			const preview = getPreview(markdown);
			expect(preview).not.toContain("What's Changed");
			expect(preview).toContain("great new features");
		});

		it("should convert markdown links to plain text in preview", () => {
			const markdown =
				"Check out [this link](https://example.com) for more details about the release.";
			const preview = getPreview(markdown);
			expect(preview).toContain("this link");
			expect(preview).not.toContain("https://example.com");
		});

		it("should remove all images from preview", () => {
			const markdown =
				"![screenshot](https://example.com/img.png)\n\nHere is the content of the release.";
			const preview = getPreview(markdown);
			expect(preview).not.toContain("img.png");
			expect(preview).toContain("content of the release");
		});

		it("should parse previewImage from frontmatter", () => {
			const [entry] = getChangelogEntries(
				new Map([
					[
						"changelog/2026-03-02-preview-image.md",
						{
							content:
								"---\ntitle: Preview\ndate: 2026-03-02\npreviewImage: /img/preview.png\n---\n\nText.\n",
							lastModified: "2026-03-02T00:00:00.000Z",
						},
					],
				]),
				new DoculaOptions(),
			);
			expect(entry.previewImage).toBe("/img/preview.png");
		});

		it("should split on paragraph boundary without ellipsis", () => {
			// First paragraph is ~350 chars, second is short
			const para1 =
				"This is the first paragraph with enough content to exceed the minimum length requirement of three hundred characters. We need to keep writing more content here to make sure it is long enough to pass the threshold that triggers truncation behavior in the preview generator. Adding even more words to ensure this paragraph exceeds three hundred characters in total length.";
			const para2 =
				"This is the second paragraph that should be cut off because it exceeds the max.";
			const markdown = `${para1}\n\n${para2}`;
			const preview = getPreview(markdown);
			expect(preview).toContain("first paragraph");
			expect(preview).not.toContain("second paragraph");
			// Clean paragraph split should not have ellipsis
			expect(preview).not.toContain("...");
		});

		it("should handle list-heavy content by splitting at list item boundaries", () => {
			const items = Array.from(
				{ length: 20 },
				(_, i) =>
					`- Feature number ${i + 1} was added to the project with great improvements`,
			);
			const markdown = items.join("\n");
			const preview = getPreview(markdown);
			// The preview ends with a complete list item, so it has no ellipsis
			expect(preview).toMatch(
				/<li>Feature number 7 [^<]* great improvements<\/li>\n<\/ul>$/,
			);
		});

		it("should return full content when markdown is shorter than minLength", () => {
			const short = "Just a brief note about this release.";
			const preview = getPreview(short);
			expect(preview).toContain("brief note");
			expect(preview).not.toContain("...");
		});

		it("should handle empty input", () => {
			const preview = getPreview("");
			expect(preview).toBe("");
		});

		it("should split at early paragraph break when no break exists past minLength", () => {
			// Short first paragraph (~50 chars), then a very long second paragraph with no breaks
			const para1 = "Short intro paragraph for the release notes.";
			const para2 =
				"This second paragraph is extremely long and has no paragraph breaks within it so the only available split point is the early paragraph break before the minimum length threshold. ".repeat(
					3,
				);
			const markdown = `${para1}\n\n${para2}`;
			const preview = getPreview(markdown);
			// Should split at the only \n\n even though it's before 300
			expect(preview).toBe(`<p>${para1}</p>`);
		});

		it("should use ellipsis only when no clean break is found", () => {
			// Single long paragraph with no breaks — must fallback to word-boundary truncation
			const longText = "word ".repeat(150);
			const preview = getPreview(longText);
			expect(preview).toMatch(/^<p>(word )+word\.\.\.<\/p>$/);
		});

		it("should preserve complete HTML blocks in preview", () => {
			const markdown =
				'<div style="position: relative;">\n  <iframe src="https://example.com/video" loading="lazy"></iframe>\n</div>\n\nThis is the text content after the video.';
			const preview = getPreview(markdown);
			expect(preview).toContain("<iframe");
			expect(preview).toContain("https://example.com/video");
			expect(preview).toContain("</div>");
		});

		it("should not truncate inside an HTML block", () => {
			// HTML block larger than 500 chars
			const longSrc = `https://example.com/${"a".repeat(500)}/video`;
			const markdown = `<div><iframe src="${longSrc}"></iframe></div>\n\nSome text after.`;
			const preview = getPreview(markdown);
			expect(preview).toContain("<iframe");
			expect(preview).toContain("</iframe>");
			expect(preview).toContain("</div>");
		});

		it("should handle self-closing tags and mismatched closing tags in preview", () => {
			// br/ is self-closing; </span> has no matching open; <section> closes before
			// <div> forcing the backward loop to skip <div> to find <section>
			const longContent = "Some long content here. ".repeat(20);
			const markdown = `<div>outer<section>mid<article>${longContent}</article></section></div>\n\n<br/>\n\n</span>Text.`;
			const preview = getPreview(markdown);
			// The preview ends after the complete HTML block
			expect(preview).toMatch(/^<div>.*<\/article><\/section><\/div>$/);
		});

		it("should not truncate inside nested HTML blocks of the same type", () => {
			const innerContent = "Inner content that is long. ".repeat(20);
			const markdown = `<div>Outer content. <div>${innerContent}</div> Outer end.</div>\n\nText after.`;
			const preview = getPreview(markdown);
			expect(preview).toContain("Outer content");
			expect(preview).toContain("Inner content");
			expect(preview).toContain("</div> Outer end.</div>");
		});

		it("should skip non-matching open tags when scanning back for a close tag", () => {
			// Overlapping/misordered tags: <a> opens, then <b> opens, then </a>
			// closes. The backward scan for </a> first sees the still-open <b> (a
			// non-match) and must skip it before finding <a>. Content must exceed
			// the 300-char minimum so the HTML-block scan actually runs.
			const filler = "word ".repeat(80);
			const markdown = `<a>${filler}<b>${filler}</a>${filler}</b>`;
			const preview = getPreview(markdown);
			// The preview has all the text, because it does not split a block
			expect(preview.match(/word/g)).toHaveLength(240);
		});

		it("should keep the first early paragraph break when later breaks precede minLength", () => {
			// Two paragraph breaks both occur before the 300-char minimum, followed
			// by a long unbroken run that pushes total length past minLength. The
			// loop sets splitIndex on the first (latest) break, then encounters the
			// earlier break with splitIndex already set, exercising the else arm.
			const markdown = `AAAA\n\nBBBB\n\n${"C".repeat(400)}`;
			const preview = getPreview(markdown);
			expect(preview).toBe("<p>AAAA</p>\n<p>BBBB</p>");
		});

		it("should append ellipsis without a word boundary when no space exists", () => {
			// A single long token with no spaces, paragraph breaks, or list items.
			// splitIndex stays -1, the fallback runs, and lastIndexOf(" ") is -1 so
			// the word-boundary trim is skipped before the ellipsis is appended.
			const markdown = "x".repeat(600);
			const preview = getPreview(markdown);
			expect(preview).toBe(`<p>${"x".repeat(500)}...</p>`);
		});

		it("should build paginated changelog pages", async () => {
			const options = new DoculaOptions();
			options.changelogPerPage = 2;

			const entries = [];
			for (let i = 0; i < 5; i++) {
				entries.push({
					title: `Entry ${i}`,
					date: `2025-01-${String(15 - i).padStart(2, "0")}`,
					formattedDate: `January ${15 - i}, 2025`,
					tag: "Added",
					tagClass: "added",
					slug: `entry-${i}`,
					content: `Content ${i}`,
					generatedHtml: `<p>Content ${i}</p>`,
					preview: `<p>Content ${i}</p>`,
					urlPath: `/changelog/entry-${i}/index.html`,
					lastModified: "2025-01-01",
				});
			}

			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				changelogEntries: entries,
				templates: {
					home: "home.hbs",
					changelog: "changelog.hbs",
					changelogEntry: "changelog-entry.hbs",
				},
			};

			const files = await renderChangelogPage(
				templateRenderer(data.templatePath),
				options,
				data,
			);
			expect(files.map((file) => file.path)).toEqual([
				"changelog/index.html",
				"changelog/page/2/index.html",
				"changelog/page/3/index.html",
			]);

			const page1 = getFileText(files, "changelog/index.html");
			expect(page1).toContain("Entry 0");
			expect(page1).toContain("Entry 1");
			expect(page1).not.toContain("Entry 2");

			const page2 = getFileText(files, "changelog/page/2/index.html");
			expect(page2).toContain("Entry 2");
			expect(page2).toContain("Entry 3");
			expect(page2).not.toContain("Entry 4");
		});

		it("should include paginated changelog pages in sitemap", () => {
			const options = new DoculaOptions();
			options.changelogPerPage = 2;

			const entries = [];
			for (let i = 0; i < 5; i++) {
				entries.push({
					title: `Entry ${i}`,
					date: `2025-01-${String(15 - i).padStart(2, "0")}`,
					formattedDate: `January ${15 - i}, 2025`,
					slug: `entry-${i}`,
					content: "",
					generatedHtml: "",
					preview: "",
					urlPath: `/changelog/entry-${i}/index.html`,
					lastModified: "2025-01-01",
				});
			}

			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				changelogEntries: entries,
				templates: {
					home: "home.hbs",
					changelog: "changelog.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, options),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/changelog</loc>");
			expect(sitemap).toContain("<loc>http://foo.com/changelog/page/2</loc>");
			expect(sitemap).toContain("<loc>http://foo.com/changelog/page/3</loc>");
			expect(sitemap).not.toContain(
				"<loc>http://foo.com/changelog/page/4</loc>",
			);
		});
	});

	describe("Docula Builder - Release to Changelog Conversion", () => {
		it("should convert a GitHub release to a DoculaChangelogEntry", () => {
			const release = {
				tag_name: "v1.9.10",
				name: "v1.9.10",
				published_at: "2023-07-02T21:06:40Z",
				body: "## What's Changed\n* upgrading packages",
				draft: false,
				prerelease: false,
			};
			const entry = getReleaseEntry(release);
			expect(entry.title).toBe("v1.9.10");
			expect(entry.slug).toBe("v1-9-10");
			expect(entry.date).toBe("2023-07-02");
			expect(entry.formattedDate).toContain("2023");
			expect(entry.tag).toBe("Release");
			expect(entry.tagClass).toBe("release");
			expect(entry.urlPath).toBe("/changelog/v1-9-10/index.html");
			expect(entry.generatedHtml).toContain("What");
		});

		it("should mark prerelease entries with Pre-release tag", () => {
			const release = {
				tag_name: "v2.0.0-beta.1",
				name: "v2.0.0 Beta 1",
				published_at: "2024-01-15T10:00:00Z",
				body: "Beta release",
				draft: false,
				prerelease: true,
			};
			const entry = getReleaseEntry(release);
			expect(entry.tag).toBe("Pre-release");
			expect(entry.tagClass).toBe("pre-release");
			expect(entry.title).toBe("v2.0.0 Beta 1");
		});

		it("should use tag_name as title when name is empty", () => {
			const release = {
				tag_name: "v1.0.0",
				name: "",
				published_at: "2023-01-01T00:00:00Z",
				body: "",
				draft: false,
				prerelease: false,
			};
			const entry = getReleaseEntry(release);
			expect(entry.title).toBe("v1.0.0");
		});

		it("should handle release with empty body", () => {
			const release = {
				tag_name: "v1.0.0",
				name: "v1.0.0",
				published_at: "2023-01-01T00:00:00Z",
				body: "",
				draft: false,
				prerelease: false,
			};
			const entry = getReleaseEntry(release);
			expect(entry.content).toBe("");
		});

		it("should handle release with missing published_at", () => {
			const release = {
				tag_name: "v1.0.0",
				name: "v1.0.0",
				body: "Some content",
				draft: false,
				prerelease: false,
			};
			const entry = getReleaseEntry(release);
			expect(entry.date).toBe("");
			expect(entry.formattedDate).toBe("");
		});

		it("should default missing release fields and ignore invalid published_at", () => {
			const release = {
				published_at: "not-a-date",
				draft: false,
			};
			const entry = getReleaseEntry(release);
			expect(entry.title).toBe("");
			expect(entry.slug).toBe("");
			expect(entry.content).toBe("");
			expect(entry.tag).toBe("Release");
			expect(entry.date).toBe("");
			expect(entry.formattedDate).toBe("");
		});

		it("should filter out draft releases in getReleasesAsChangelogEntries", () => {
			const releases = [
				{
					tag_name: "v1.0.0",
					name: "v1.0.0",
					published_at: "2023-01-01T00:00:00Z",
					body: "First",
					draft: false,
					prerelease: false,
				},
				{
					tag_name: "v1.1.0",
					name: "v1.1.0",
					published_at: "2023-02-01T00:00:00Z",
					body: "Draft",
					draft: true,
					prerelease: false,
				},
				{
					tag_name: "v1.2.0",
					name: "v1.2.0",
					published_at: "2023-03-01T00:00:00Z",
					body: "Third",
					draft: false,
					prerelease: false,
				},
			];
			const entries = getReleasesAsChangelogEntries(
				releases,
				new DoculaOptions(),
			);
			expect(entries.length).toBe(2);
			expect(entries[0].title).toBe("v1.0.0");
			expect(entries[1].title).toBe("v1.2.0");
		});

		it("should return empty array for empty releases", () => {
			const entries = getReleasesAsChangelogEntries([], new DoculaOptions());
			expect(entries).toStrictEqual([]);
		});

		it("should build with enableReleaseChangelog enabled and merge release entries with file entries", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-release-changelog-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.githubPath = "jaredwray/docula";
			options.enableReleaseChangelog = true;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
				// File-based entries should exist
				expect(
					fs.existsSync(
						`${options.output}/changelog/2025-01-15-new-feature/index.html`,
					),
				).toBe(true);
				// Release-based entries should also exist (from mock data)
				expect(
					fs.existsSync(`${options.output}/changelog/v1-9-10/index.html`),
				).toBe(true);
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should not include release entries when enableReleaseChangelog is false", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-no-release-changelog-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.enableReleaseChangelog = false;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
				// File-based entries should still exist
				expect(
					fs.existsSync(
						`${options.output}/changelog/2025-01-15-new-feature/index.html`,
					),
				).toBe(true);
				// Release-based entries should NOT exist
				expect(
					fs.existsSync(`${options.output}/changelog/v1-9-10/index.html`),
				).toBe(false);
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should skip changelog pages when no changelog entries exist", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-no-changelog-pages-test");
			options.sitePath = cloneFixture("test/fixtures/single-page-site");
			options.enableReleaseChangelog = false;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					false,
				);
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should call onReleaseChangelog hook to modify release entries", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-on-release-changelog-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.githubPath = "jaredwray/docula";
			options.enableReleaseChangelog = true;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			let hookCalled = false;
			let receivedConsole: unknown;
			builder.onReleaseChangelog = (entries, console) => {
				hookCalled = true;
				receivedConsole = console;
				// Modify titles and filter to only first 2 entries
				return entries.slice(0, 2).map((entry) => ({
					...entry,
					title: `Modified: ${entry.title}`,
				}));
			};

			try {
				await builder.build();
				expect(hookCalled).toBe(true);
				expect(receivedConsole).toBeDefined();
				expect(typeof (receivedConsole as Record<string, unknown>).info).toBe(
					"function",
				);
				expect(typeof (receivedConsole as Record<string, unknown>).error).toBe(
					"function",
				);
				const changelog = await fs.promises.readFile(
					`${options.output}/changelog/index.html`,
					"utf8",
				);
				expect(changelog).toContain("Modified:");
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should call async onReleaseChangelog hook", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-on-release-changelog-async-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.githubPath = "jaredwray/docula";
			options.enableReleaseChangelog = true;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			builder.onReleaseChangelog = async (entries, _console) =>
				entries.filter((e) => e.tag === "Release");

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should handle onReleaseChangelog hook errors gracefully", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-on-release-changelog-error-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.githubPath = "jaredwray/docula";
			options.enableReleaseChangelog = true;
			options.quiet = true;
			const builder = new DoculaBuilder(options);
			builder.console.quiet = true;
			// Inject releases so the hook always runs, independent of the GitHub
			// HTTP mock module-graph. Stub console.error so the expected log does
			// not leak to stderr (Vitest reports that as `✘ [error] ...`).
			vi.spyOn(builder, "getGithubData").mockResolvedValue({
				releases: githubMockReleases,
				contributors: githubMockContributors,
				// biome-ignore lint/suspicious/noExplicitAny: minimal GithubData stub
			} as any);
			const errorSpy = vi
				.spyOn(builder.console, "error")
				.mockImplementation(() => {});

			builder.onReleaseChangelog = (_entries, _console) => {
				throw new Error("Hook failed");
			};

			try {
				// Should not throw — error is caught and logged
				await builder.build();
				expect(errorSpy).toHaveBeenCalledWith(
					expect.stringContaining("onReleaseChangelog error: Hook failed"),
				);
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
			} finally {
				errorSpy.mockRestore();
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should work normally when onReleaseChangelog is not set", async () => {
			const options = new DoculaOptions();
			options.output = makeTempDir("build-no-on-release-changelog-test");
			options.sitePath = cloneFixture("test/fixtures/changelog-site");
			options.githubPath = "jaredwray/docula";
			options.enableReleaseChangelog = true;
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/changelog/index.html`)).toBe(
					true,
				);
				expect(
					fs.existsSync(`${options.output}/changelog/v1-9-10/index.html`),
				).toBe(true);
			} finally {
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});
	});

	describe("Docula Builder - Build Changelog Feed JSON", () => {
		it("should build changelog.json with valid entries", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "My Site",
				siteDescription: "Site description",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [
					{
						title: "Release v2.0",
						date: "2025-03-01",
						formattedDate: "March 1, 2025",
						tag: "Added",
						tagClass: "added",
						slug: "release-v2-0",
						content: "# Release v2.0\n\nNew features added.",
						generatedHtml: "<h1>Release v2.0</h1><p>New features added.</p>",
						preview: "New features added.",
						previewImage: "/img/v2.png",
						urlPath: "/changelog/release-v2-0/",
						lastModified: "2025-03-01",
					},
					{
						title: "Release v1.0",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "release-v1-0",
						content: "# Release v1.0\n\nInitial release.",
						generatedHtml: "<h1>Release v1.0</h1><p>Initial release.</p>",
						preview: "Initial release.",
						urlPath: "/changelog/release-v1-0/",
						lastModified: "2025-01-15",
					},
				],
			};

			const raw = getFileText(renderChangelogFeedJson(data), "changelog.json");
			const feed = JSON.parse(raw);

			expect(feed.version).toBe("https://jsonfeed.org/version/1.1");
			expect(feed.title).toBe("My Site");
			expect(feed.description).toBe("Site description");
			expect(feed.home_page_url).toBe("http://foo.com/");
			expect(feed.feed_url).toBe("http://foo.com/changelog.json");
			expect(feed.items).toHaveLength(2);

			const first = feed.items[0];
			expect(first.id).toBe("release-v2-0");
			expect(first.title).toBe("Release v2.0");
			expect(first.url).toBe("http://foo.com/changelog/release-v2-0/");
			expect(first.date_published).toBe("2025-03-01");
			expect(first.date_modified).toBe("2025-03-01");
			expect(first.summary).toBe("New features added.");
			expect(first.content_html).toBe(
				"<h1>Release v2.0</h1><p>New features added.</p>",
			);
			expect(first.content_text).toBe("# Release v2.0\n\nNew features added.");
			expect(first.tags).toEqual(["Added"]);
			expect(first.image).toBe("/img/v2.png");

			const second = feed.items[1];
			expect(second.id).toBe("release-v1-0");
			expect(second.title).toBe("Release v1.0");
			expect(second.tags).toBeUndefined();
			expect(second.image).toBeUndefined();
		});

		it("should not create file when changelogEntries is empty", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [],
			};

			expect(renderChangelogFeedJson(data)).toEqual([]);
		});

		it("should not create file when changelogEntries is undefined", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
			};

			expect(renderChangelogFeedJson(data)).toEqual([]);
		});

		it("should omit optional fields when not present in entry", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [
					{
						title: "Minimal Entry",
						date: "2025-01-01",
						formattedDate: "January 1, 2025",
						slug: "minimal-entry",
						content: "",
						generatedHtml: "",
						preview: "Minimal preview.",
						urlPath: "/changelog/minimal-entry/",
						lastModified: "2025-01-01",
					},
				],
			};

			const raw = getFileText(renderChangelogFeedJson(data), "changelog.json");
			const feed = JSON.parse(raw);
			const item = feed.items[0];

			expect(item.tags).toBeUndefined();
			expect(item.image).toBeUndefined();
			expect(item.content_html).toBeUndefined();
			expect(item.content_text).toBeUndefined();
		});

		it("should build correct URLs with baseUrl prefix", () => {
			const data: DoculaData = {
				...defaultPathFields,
				baseUrl: "/docs",
				changelogUrl: "/docs/changelog",
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [
					{
						title: "Release v1.0",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "release-v1-0",
						content: "Content here.",
						generatedHtml: "<p>Content here.</p>",
						preview: "Content here.",
						urlPath: "/docs/changelog/release-v1-0/",
						lastModified: "2025-01-15",
					},
				],
			};

			const raw = getFileText(renderChangelogFeedJson(data), "changelog.json");
			const feed = JSON.parse(raw);

			expect(feed.home_page_url).toBe("http://foo.com/docs/");
			expect(feed.feed_url).toBe("http://foo.com/docs/changelog.json");
			expect(feed.items[0].url).toBe(
				"http://foo.com/docs/changelog/release-v1-0/",
			);
		});

		it("should include changelog.json in sitemap when entries exist", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				hasChangelog: true,
				templates: {
					home: "home.hbs",
					changelogEntry: "changelog-entry.hbs",
				},
				changelogEntries: [
					{
						title: "Release v1.0",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "release-v1-0",
						content: "Content.",
						generatedHtml: "<p>Content.</p>",
						preview: "Content.",
						urlPath: "/changelog/release-v1-0/",
						lastModified: "2025-01-15",
					},
				],
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/changelog.json</loc>");
			expect(sitemap).toContain(
				"<loc>http://foo.com/changelog-latest.json</loc>",
			);
		});

		it("should not include changelog.json in sitemap when no entries", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, new DoculaOptions()),
				"sitemap.xml",
			);
			expect(sitemap).not.toContain("changelog.json");
			expect(sitemap).not.toContain("changelog-latest.json");
		});
	});

	describe("Docula Builder - Build Changelog Latest Feed JSON", () => {
		it("should build changelog-latest.json limited to changelogPerPage entries", () => {
			const options = new DoculaOptions();
			options.changelogPerPage = 2;
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "My Site",
				siteDescription: "Site description",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [
					{
						title: "Release v3.0",
						date: "2025-06-01",
						formattedDate: "June 1, 2025",
						slug: "release-v3-0",
						content: "Third release.",
						generatedHtml: "<p>Third release.</p>",
						preview: "Third release.",
						urlPath: "/changelog/release-v3-0/",
						lastModified: "2025-06-01",
					},
					{
						title: "Release v2.0",
						date: "2025-03-01",
						formattedDate: "March 1, 2025",
						slug: "release-v2-0",
						content: "Second release.",
						generatedHtml: "<p>Second release.</p>",
						preview: "Second release.",
						urlPath: "/changelog/release-v2-0/",
						lastModified: "2025-03-01",
					},
					{
						title: "Release v1.0",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "release-v1-0",
						content: "First release.",
						generatedHtml: "<p>First release.</p>",
						preview: "First release.",
						urlPath: "/changelog/release-v1-0/",
						lastModified: "2025-01-15",
					},
				],
			};

			const raw = getFileText(
				renderChangelogLatestFeedJson(data, options),
				"changelog-latest.json",
			);
			const feed = JSON.parse(raw);

			expect(feed.version).toBe("https://jsonfeed.org/version/1.1");
			expect(feed.title).toBe("My Site");
			expect(feed.feed_url).toBe("http://foo.com/changelog-latest.json");
			expect(feed.items).toHaveLength(2);
			expect(feed.items[0].id).toBe("release-v3-0");
			expect(feed.items[1].id).toBe("release-v2-0");
		});

		it("should include all entries when fewer than changelogPerPage", () => {
			const options = new DoculaOptions();
			options.changelogPerPage = 20;
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [
					{
						title: "Release v1.0",
						date: "2025-01-15",
						formattedDate: "January 15, 2025",
						slug: "release-v1-0",
						content: "Content.",
						generatedHtml: "<p>Content.</p>",
						preview: "Content.",
						urlPath: "/changelog/release-v1-0/",
						lastModified: "2025-01-15",
					},
				],
			};

			const raw = getFileText(
				renderChangelogLatestFeedJson(data, options),
				"changelog-latest.json",
			);
			const feed = JSON.parse(raw);

			expect(feed.items).toHaveLength(1);
			expect(feed.items[0].id).toBe("release-v1-0");
		});

		it("should not create file when changelogEntries is empty", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
				changelogEntries: [],
			};

			expect(renderChangelogLatestFeedJson(data, new DoculaOptions())).toEqual(
				[],
			);
		});

		it("should not create file when changelogEntries is undefined", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				sitePath: "test/fixtures/changelog-site",
				templatePath: "test/fixtures/template-example",
				output: "",
			};

			expect(renderChangelogLatestFeedJson(data, new DoculaOptions())).toEqual(
				[],
			);
		});
	});
});
