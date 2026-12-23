import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder } from "../src/builder.js";
import { DoculaConsole } from "../src/console.js";
import { DoculaOptions } from "../src/options.js";
import {
	cleanupAfterEachBuildOnly,
	makeTempDir,
	setupGithubMock,
} from "./test-helpers.js";

vi.mock("@cacheable/net");

describe("DoculaBuilder - LLM", () => {
	const console = new DoculaConsole();
	console.quiet = true;

	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	describe("Docula Builder - LLM Files", () => {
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
	});
});
