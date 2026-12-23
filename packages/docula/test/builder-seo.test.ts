import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder } from "../src/builder.js";
import { DoculaOptions } from "../src/options.js";
import {
	cleanupAfterEachBuildOnly,
	cloneFixture,
	makeTempDir,
	setupGithubMock,
} from "./test-helpers.js";

vi.mock("@cacheable/net");

describe("DoculaBuilder - SEO", () => {
	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	describe("Docula Builder - Build Robots and Sitemap", () => {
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
	});
});
