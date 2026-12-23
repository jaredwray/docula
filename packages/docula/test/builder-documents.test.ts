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

describe("DoculaBuilder - Documents", () => {
	afterEach(() => {
		cleanupAfterEachBuildOnly();
	});
	beforeEach(() => {
		setupGithubMock();
	});

	describe("Docula Builder - Content Assets", () => {
		it("should copy non-markdown files from docs to output docs", async () => {
			const tempSitePath = cloneFixture(
				"test/fixtures/multi-page-site",
				"content-assets-docs-site",
			);
			const options = new DoculaOptions();
			options.output = makeTempDir("content-assets-docs");
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(
					fs.existsSync(
						`${options.output}/docs/front-matter/images/diagram.png`,
					),
				).toBe(true);
				expect(
					fs.existsSync(
						`${options.output}/docs/front-matter/assets/sample.pdf`,
					),
				).toBe(true);

				const diagramContent = await fs.promises.readFile(
					`${options.output}/docs/front-matter/images/diagram.png`,
					"utf8",
				);
				expect(diagramContent).toContain("test diagram content");

				const pdfContent = await fs.promises.readFile(
					`${options.output}/docs/front-matter/assets/sample.pdf`,
					"utf8",
				);
				expect(pdfContent).toContain("test pdf content");

				expect(fs.existsSync(`${options.output}/docs/front-matter.md`)).toBe(
					false,
				);
			} finally {
				fs.rmSync(tempSitePath, { recursive: true, force: true });
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should copy non-markdown files from changelog to output changelog", async () => {
			const tempSitePath = cloneFixture(
				"test/fixtures/mega-page-site",
				"content-assets-changelog-site",
			);
			const options = new DoculaOptions();
			options.output = makeTempDir("content-assets-changelog");
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(
					fs.existsSync(
						`${options.output}/changelog/images/release-screenshot.png`,
					),
				).toBe(true);

				const screenshotContent = await fs.promises.readFile(
					`${options.output}/changelog/images/release-screenshot.png`,
					"utf8",
				);
				expect(screenshotContent).toContain("test screenshot content");

				expect(
					fs.existsSync(
						`${options.output}/changelog/2025-01-15-new-feature.md`,
					),
				).toBe(false);
			} finally {
				fs.rmSync(tempSitePath, { recursive: true, force: true });
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should only copy files with allowed asset extensions", async () => {
			const tempSitePath = makeTempDir("content-assets-extensions-site");
			const docsPath = `${tempSitePath}/docs`;

			await fs.promises.mkdir(docsPath, { recursive: true });
			await fs.promises.writeFile(
				`${docsPath}/index.md`,
				"---\ntitle: Home\ndescription: Test home page\n---\n# Home\n![Photo](photo.jpg)\nContent",
			);
			await fs.promises.writeFile(`${docsPath}/photo.jpg`, "jpg content");
			await fs.promises.writeFile(`${docsPath}/script.sh`, "#!/bin/bash");
			await fs.promises.writeFile(`${tempSitePath}/README.md`, "# Test");

			const options = new DoculaOptions();
			options.output = `${tempSitePath}/dist`;
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(fs.existsSync(`${options.output}/docs/photo.jpg`)).toBe(true);
				expect(fs.existsSync(`${options.output}/docs/script.sh`)).toBe(false);
			} finally {
				await fs.promises.rm(tempSitePath, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should respect custom allowedAssets from options", async () => {
			const tempSitePath = makeTempDir("content-assets-custom-ext-site");
			const docsPath = `${tempSitePath}/docs`;

			await fs.promises.mkdir(docsPath, { recursive: true });
			await fs.promises.writeFile(
				`${docsPath}/index.md`,
				"---\ntitle: Home\ndescription: Test home page\n---\n# Home\n![Custom](custom.xyz)\n![Photo](photo.jpg)\nContent",
			);
			await fs.promises.writeFile(`${docsPath}/photo.jpg`, "jpg content");
			await fs.promises.writeFile(`${docsPath}/custom.xyz`, "custom content");
			await fs.promises.writeFile(`${tempSitePath}/README.md`, "# Test");

			const options = new DoculaOptions();
			options.output = `${tempSitePath}/dist`;
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.allowedAssets = [".xyz"];
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(fs.existsSync(`${options.output}/docs/custom.xyz`)).toBe(true);
				expect(fs.existsSync(`${options.output}/docs/photo.jpg`)).toBe(false);
			} finally {
				await fs.promises.rm(tempSitePath, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should copy sibling assets into non-index document output directories", async () => {
			const tempSitePath = cloneFixture(
				"test/fixtures/multi-page-site",
				"content-assets-sibling-site",
			);
			const options = new DoculaOptions();
			options.output = makeTempDir("content-assets-sibling");
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(
					fs.existsSync(
						`${options.output}/docs/front-matter/images/diagram.png`,
					),
				).toBe(true);
				expect(
					fs.existsSync(
						`${options.output}/docs/front-matter/assets/sample.pdf`,
					),
				).toBe(true);

				expect(
					fs.existsSync(
						`${options.output}/docs/readme-example/images/diagram.png`,
					),
				).toBe(true);

				expect(
					fs.existsSync(
						`${options.output}/docs/no-front-matter/images/diagram.png`,
					),
				).toBe(false);
				expect(
					fs.existsSync(
						`${options.output}/docs/generics-doc/images/diagram.png`,
					),
				).toBe(false);
			} finally {
				fs.rmSync(tempSitePath, { recursive: true, force: true });
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should NOT copy unreferenced assets from docs", async () => {
			const tempSitePath = makeTempDir("content-assets-unreferenced-site");
			const docsPath = `${tempSitePath}/docs`;

			await fs.promises.mkdir(docsPath, { recursive: true });
			await fs.promises.writeFile(
				`${docsPath}/index.md`,
				"---\ntitle: Home\ndescription: Test home page\n---\n# Home\n![Used](used.png)\nContent",
			);
			await fs.promises.writeFile(`${docsPath}/used.png`, "used content");
			await fs.promises.writeFile(`${docsPath}/unused.png`, "unused content");
			await fs.promises.writeFile(`${tempSitePath}/README.md`, "# Test");

			const options = new DoculaOptions();
			options.output = `${tempSitePath}/dist`;
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();

				expect(fs.existsSync(`${options.output}/docs/used.png`)).toBe(true);
				expect(fs.existsSync(`${options.output}/docs/unused.png`)).toBe(false);
			} finally {
				await fs.promises.rm(tempSitePath, {
					recursive: true,
					force: true,
				});
			}
		});

		it("should handle docs directory with no non-markdown files", async () => {
			const tempSitePath = cloneFixture(
				"test/fixtures/single-page-site",
				"content-assets-no-assets-site",
			);
			const options = new DoculaOptions();
			options.output = makeTempDir("content-assets-no-assets");
			options.sitePath = tempSitePath;
			options.githubPath = "jaredwray/docula";
			options.siteTitle = "docula";
			options.siteDescription = "Beautiful Website for Your Projects";
			options.siteUrl = "https://docula.org";
			options.quiet = true;
			const builder = new DoculaBuilder(options);

			try {
				await builder.build();
				expect(fs.existsSync(`${options.output}/index.html`)).toBe(true);
			} finally {
				fs.rmSync(tempSitePath, { recursive: true, force: true });
				await fs.promises.rm(options.output, {
					recursive: true,
					force: true,
				});
			}
		});
	});
});
