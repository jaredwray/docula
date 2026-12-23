import { describe, expect, it } from "vitest";
import { createSiteData } from "../src/site-data.js";
import { defaultSiteOptions } from "../src/site-options.js";
import { renderSite } from "../src/site-render.js";
import type { DoculaOpenApiSpecEntry, DoculaOutputFile } from "../src/types.js";
import { makeSiteFiles } from "./site-files-helper.js";

const flags =
	"api={{hasApi}} changelog={{hasChangelog}} search={{enableSearch}}";
const templates = new Map([
	["home.hbs", `HOME ${flags} {{{content}}}`],
	["docs.hbs", "DOCS {{title}}"],
	["api.hbs", "API {{apiSpec.info.title}}"],
	["changelog.hbs", "CHANGELOG {{#each entries}}{{title}}{{/each}}"],
	["changelog-entry.hbs", "ENTRY {{title}}"],
]);

const readme = { "README.md": "Welcome" };
const docs = { "docs/guide.md": "---\ntitle: Guide\n---\nText" };
const changelog = {
	"changelog/first.md": "---\ntitle: First\ndate: 2026-01-01\n---\nText",
};
const specText = '{ "openapi": "3.0.0", "info": { "title": "Users" } }\n';
const openApiSpecs: DoculaOpenApiSpecEntry[] = [
	{
		name: "API",
		url: "/api/swagger.json",
		file: { path: "api/swagger.json", content: specText },
	},
];

const makeData = (
	texts: Record<string, string>,
	specs?: DoculaOpenApiSpecEntry[],
) =>
	createSiteData({
		options: defaultSiteOptions,
		files: makeSiteFiles(texts),
		openApiSpecs: specs,
	});

const withoutTemplates = (...names: string[]) =>
	new Map([...templates].filter(([name]) => !names.includes(name)));

const toTexts = (files: DoculaOutputFile[]) =>
	Object.fromEntries(files.map((file) => [file.path, file.content]));

describe("renderSite", () => {
	it("renders each page and each feed of a site from memory", async () => {
		const files = await renderSite({
			data: await makeData({ ...readme, ...docs, ...changelog }, openApiSpecs),
			options: defaultSiteOptions,
			templates,
		});

		const texts = toTexts(files);
		expect(Object.keys(texts).sort()).toEqual([
			"api/index.html",
			"api/swagger.json",
			"changelog-latest.json",
			"changelog.json",
			"changelog/first/index.html",
			"changelog/index.html",
			"docs/guide/index.html",
			"feed.xml",
			"index.html",
			"llms-full.txt",
			"llms.txt",
			"robots.txt",
			"search-index.json",
			"sitemap.xml",
		]);
		expect(texts).toMatchObject({
			"index.html": "HOME api=true changelog=true search=true ",
			"docs/guide/index.html": "DOCS Guide",
			"api/index.html": "API Users",
			"api/swagger.json": specText,
			"changelog/index.html": "CHANGELOG First",
			"changelog/first/index.html": "ENTRY First",
		});
	});

	it.each([
		{ content: "documents", texts: docs, specs: undefined, home: "DOCS Guide" },
		{ content: "an API", texts: {}, specs: openApiSpecs, home: "API Users" },
	])(
		"uses $content as the home page when the site has no README",
		async ({ texts, specs, home }) => {
			const files = await renderSite({
				data: await makeData(texts, specs),
				options: defaultSiteOptions,
				templates,
			});

			expect(toTexts(files)["index.html"]).toBe(home);
		},
	);

	it("reports an error and renders no home page when the site has no content", async () => {
		const errors: string[] = [];
		const files = await renderSite({
			data: await makeData({}),
			options: defaultSiteOptions,
			templates,
			logger: {
				step() {},
				fileBuilt() {},
				error: (message) => errors.push(message),
			},
		});

		expect(files.map((file) => file.path)).not.toContain("index.html");
		expect(errors).toEqual([
			expect.stringContaining("No content found for the home page"),
		]);
	});

	it("does not link to pages that have no template", async () => {
		const files = await renderSite({
			data: await makeData({ ...readme, ...changelog }, openApiSpecs),
			options: defaultSiteOptions,
			templates: withoutTemplates("api.hbs", "changelog.hbs"),
		});

		const texts = toTexts(files);
		expect(texts["index.html"]).toContain(
			"api=false changelog=false search=false",
		);
		expect(texts["sitemap.xml"]).not.toMatch(/api|changelog/);
		expect(Object.keys(texts)).toEqual([
			"index.html",
			"sitemap.xml",
			"robots.txt",
			"llms.txt",
			"llms-full.txt",
		]);
	});

	it("renders no changelog feeds without a template for the entries", async () => {
		const files = await renderSite({
			data: await makeData({ ...readme, ...changelog }),
			options: defaultSiteOptions,
			templates: withoutTemplates("changelog-entry.hbs"),
		});

		const paths = files.map((file) => file.path);
		expect(paths).toContain("changelog/index.html");
		expect(paths).not.toContain("changelog.json");
		expect(paths).not.toContain("changelog-latest.json");
	});

	it("shows the README on the home page when the site has no documents", async () => {
		const files = await renderSite({
			data: await makeData(readme),
			options: defaultSiteOptions,
			templates,
		});

		expect(toTexts(files)["index.html"]).toContain("<p>Welcome</p>");
	});

	it("puts the assets after the pages and before the LLM files", async () => {
		const asset = { path: "logo.png", bytes: new Uint8Array([1, 2, 3]) };
		const files = await renderSite({
			data: await makeData({ ...readme, ...docs }),
			options: defaultSiteOptions,
			templates,
			assets: [asset],
		});

		const paths = files.map((file) => file.path);
		const index = paths.indexOf("logo.png");
		expect(files[index]).toBe(asset);
		expect(paths.slice(index + 1)).toEqual([
			"llms.txt",
			"llms-full.txt",
			"search-index.json",
		]);
	});

	it("does not change the site data", async () => {
		const data = await makeData(
			{ ...readme, ...docs, ...changelog },
			openApiSpecs,
		);
		const before = structuredClone(data);

		await renderSite({ data, options: defaultSiteOptions, templates });

		expect(data).toEqual(before);
	});

	it.each(["home", "docs"])(
		"rejects a site that needs the missing template %s",
		async (name) => {
			await expect(
				renderSite({
					data: await makeData({ ...readme, ...docs }),
					options: defaultSiteOptions,
					templates: withoutTemplates(`${name}.hbs`),
				}),
			).rejects.toThrow(`The template folder has no page template: ${name}`);
		},
	);
});
