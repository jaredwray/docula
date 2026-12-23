import fs from "node:fs";
import { CacheableNet } from "@cacheable/net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoculaBuilder } from "../src/builder.js";
import { DoculaOptions } from "../src/options.js";
import githubMockContributors from "./fixtures/data-mocks/github-contributors.json";
import githubMockReleases from "./fixtures/data-mocks/github-releases.json";
import {
	cleanupAfterEachBuildOnly,
	cloneFixture,
	makeTempDir,
	setupGithubMock,
} from "./test-helpers.js";

vi.mock("@cacheable/net");

describe("DoculaBuilder - Changelog", () => {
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
	});

	describe("Docula Builder - Release to Changelog Conversion", () => {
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
});
