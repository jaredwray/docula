import { describe, expect, it } from "vitest";
import {
	renderAllApiPages,
	renderApiHomePage,
	resolveOpenApiSpecUrl,
} from "../src/builder-api.js";
import { renderSiteMapPage } from "../src/builder-seo.js";
import { defaultSiteOptions } from "../src/site-options.js";
import { createTemplateRenderer } from "../src/template-engine.js";
import { selectTemplates } from "../src/template-files.js";
import type { DoculaData } from "../src/types.js";
import {
	getFileText,
	loadTemplateFiles,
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

describe("DoculaBuilder - API", () => {
	describe("Docula Builder - OpenAPI API Documentation", () => {
		it("should build the API page when openApiUrl is configured", async () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				openApiSpecs: [
					{
						name: "API Reference",
						url: "https://petstore.swagger.io/v2/swagger.json",
					},
				],
				templates: {
					home: "home.hbs",

					api: "api.hbs",
				},
			};

			const apiPage = getFileText(
				await renderAllApiPages(
					templateRenderer("../docula/templates/classic"),
					data,
				),
				"api/index.html",
			);
			expect(apiPage).toContain("API Reference");
			expect(apiPage).toContain("docula");
		});

		it("should include /api in sitemap when openApiUrl and api template are configured", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				openApiSpecs: [
					{
						name: "API Reference",
						url: "https://petstore.swagger.io/v2/swagger.json",
					},
				],
				templates: {
					home: "home.hbs",

					api: "api.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, defaultSiteOptions),
				"sitemap.xml",
			);
			expect(sitemap).toContain("<loc>http://foo.com/api</loc>");
		});

		it("should not include /api in sitemap when openApiUrl is configured but api template is missing", () => {
			const data: DoculaData = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "docula",
				siteDescription: "Beautiful Website for Your Projects",
				openApiSpecs: [
					{
						name: "API Reference",
						url: "https://petstore.swagger.io/v2/swagger.json",
					},
				],
				templates: {
					home: "home.hbs",
				},
			};

			const sitemap = getFileText(
				renderSiteMapPage(data, defaultSiteOptions),
				"sitemap.xml",
			);
			expect(sitemap).not.toContain("<loc>http://foo.com/api</loc>");
		});

		it("should get api template when template directory has api.hbs", () => {
			const templateData = selectTemplates(
				loadTemplateFiles("../docula/templates/classic"),
				false,
				false,
			);
			expect(templateData.api).toBe("api.hbs");
		});

		it("should not get api template when template directory lacks api.hbs", () => {
			const templateData = selectTemplates(
				loadTemplateFiles("../docula/test/fixtures/template-example/"),
				false,
				false,
			);
			expect(templateData.api).toBeUndefined();
		});
	});

	describe("Docula Builder - spec resolution helpers", () => {
		it("resolveOpenApiSpecUrl returns undefined when no spec url", () => {
			const data = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
			} as DoculaData;
			expect(resolveOpenApiSpecUrl(data)).toBeUndefined();

			data.openApiSpecs = [];
			expect(resolveOpenApiSpecUrl(data)).toBeUndefined();
		});

		it("resolveOpenApiSpecUrl returns remote url unchanged", () => {
			const data = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				openApiSpecs: [{ name: "Remote", url: "https://example.com/api.json" }],
			} as DoculaData;
			expect(resolveOpenApiSpecUrl(data)).toBe("https://example.com/api.json");
		});

		it("resolveOpenApiSpecUrl normalizes a relative local url", () => {
			const data = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				openApiSpecs: [{ name: "Local", url: "api/swagger.json" }],
			} as DoculaData;
			expect(resolveOpenApiSpecUrl(data)).toBe(
				"http://foo.com/api/swagger.json",
			);
		});

		it("resolveOpenApiSpecUrl keeps an absolute local url as-is", () => {
			const data = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				openApiSpecs: [{ name: "Local", url: "/api/swagger.json" }],
			} as DoculaData;
			expect(resolveOpenApiSpecUrl(data)).toBe(
				"http://foo.com/api/swagger.json",
			);
		});
	});

	describe("Docula Builder - API Home Page", () => {
		it.each([
			{ missing: "spec", values: { templates: { api: "api.hbs" } } },
			{
				missing: "API template",
				values: { openApiSpecs: [{ name: "API", url: "/api/swagger.json" }] },
			},
		])(
			"should throw error when the site has no $missing",
			async ({ values }) => {
				const data: DoculaData = {
					...defaultPathFields,
					siteUrl: "http://foo.com",
					siteTitle: "docula",
					siteDescription: "Beautiful Website for Your Projects",
					...values,
				};

				await expect(
					renderApiHomePage(
						templateRenderer("../docula/test/fixtures/template-example"),
						data,
					),
				).rejects.toThrow("No API template or openApiUrl found");
			},
		);
	});

	describe("Docula Builder - API page without a spec", () => {
		it("renders no API page without a spec or an API template", async () => {
			const renderTemplate = createTemplateRenderer(new Map());
			const data = {
				...defaultPathFields,
				siteUrl: "http://foo.com",
				siteTitle: "test",
				siteDescription: "test",
				templates: { home: "home.hbs", api: "api.hbs" },
			} as DoculaData;

			// No openApiSpecs set
			expect(await renderAllApiPages(renderTemplate, data)).toEqual([]);

			// Empty array
			data.openApiSpecs = [];
			expect(await renderAllApiPages(renderTemplate, data)).toEqual([]);

			// No template
			data.openApiSpecs = [{ name: "Test", url: "swagger.json" }];
			data.templates = { home: "home.hbs" };
			expect(await renderAllApiPages(renderTemplate, data)).toEqual([]);
		});
	});
});
