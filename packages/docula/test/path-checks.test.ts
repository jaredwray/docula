import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	assertInsideOutput,
	assertSafeOutputRoot,
	isConfinedDirectory,
	isConfinedRegularFile,
	isPathWithinBasePath,
	isSafeCacheDirectory,
	removeSymbolicLink,
	toPosixPath,
} from "../src/path-checks.js";
import { makeTempDir } from "./test-helpers.js";

describe("path-checks", () => {
	describe("isPathWithinBasePath", () => {
		const base = path.resolve("base");

		it("returns true for the base path itself", () => {
			expect(isPathWithinBasePath(base, base)).toBe(true);
		});

		it("returns true for a nested path", () => {
			expect(isPathWithinBasePath(path.join(base, "a", "b"), base)).toBe(true);
		});

		it("returns false for a sibling escape", () => {
			expect(isPathWithinBasePath(path.resolve("other"), base)).toBe(false);
		});

		it("returns false for a parent traversal", () => {
			expect(isPathWithinBasePath(path.join(base, ".."), base)).toBe(false);
		});

		it("allows a nested name that starts with two dots", () => {
			expect(isPathWithinBasePath(path.join(base, "...md"), base)).toBe(true);
		});
	});

	describe("isConfinedRegularFile", () => {
		it("accepts a regular file inside the base path", () => {
			const base = makeTempDir("confined-file");
			const filePath = path.join(base, "readme.md");
			fs.writeFileSync(filePath, "ok");
			expect(isConfinedRegularFile(filePath, base)).toBe(true);
		});

		it("rejects a missing path, a directory, and a symbolic link", () => {
			const base = makeTempDir("confined-file-reject");
			const outside = makeTempDir("confined-file-outside");
			const target = path.join(outside, "secret.txt");
			fs.writeFileSync(target, "secret");
			fs.mkdirSync(path.join(base, "folder"));
			fs.symlinkSync(target, path.join(base, "link.txt"));

			expect(isConfinedRegularFile(path.join(base, "missing.txt"), base)).toBe(
				false,
			);
			expect(isConfinedRegularFile(path.join(base, "folder"), base)).toBe(
				false,
			);
			expect(isConfinedRegularFile(path.join(base, "link.txt"), base)).toBe(
				false,
			);
		});

		it("rejects a regular file whose real path leaves the base path", () => {
			const base = makeTempDir("confined-file-parent");
			const outside = makeTempDir("confined-file-parent-out");
			fs.writeFileSync(path.join(outside, "note.txt"), "note");
			fs.symlinkSync(outside, path.join(base, "docs"));
			expect(
				isConfinedRegularFile(path.join(base, "docs", "note.txt"), base),
			).toBe(false);
		});
	});

	describe("isConfinedDirectory", () => {
		it("accepts a real directory inside the base path", () => {
			const base = makeTempDir("confined-dir");
			const dirPath = path.join(base, "docs");
			fs.mkdirSync(dirPath);
			expect(isConfinedDirectory(dirPath, base)).toBe(true);
		});

		it("rejects a missing path, a file, and a symbolic link", () => {
			const base = makeTempDir("confined-dir-reject");
			const outside = makeTempDir("confined-dir-outside");
			fs.writeFileSync(path.join(base, "file.txt"), "x");
			fs.symlinkSync(outside, path.join(base, "link"));

			expect(isConfinedDirectory(path.join(base, "missing"), base)).toBe(false);
			expect(isConfinedDirectory(path.join(base, "file.txt"), base)).toBe(
				false,
			);
			expect(isConfinedDirectory(path.join(base, "link"), base)).toBe(false);
		});
	});

	describe("assertInsideOutput", () => {
		it("returns the resolved path when it stays inside output", () => {
			const output = makeTempDir("assert-output");
			const candidate = path.join(output, "docs", "index.html");
			expect(assertInsideOutput(output, candidate)).toBe(
				path.resolve(candidate),
			);
		});

		it("throws when the path leaves the output directory", () => {
			const output = makeTempDir("assert-output-escape");
			expect(() =>
				assertInsideOutput(output, path.join(output, "..", "escaped.html")),
			).toThrow("Output path leaves the output directory");
		});

		it("throws when the output directory is a symbolic link", () => {
			const realOutput = makeTempDir("assert-output-real");
			const linkOutput = path.join(makeTempDir("assert-output-link"), "dist");
			fs.symlinkSync(realOutput, linkOutput);
			expect(() =>
				assertInsideOutput(linkOutput, path.join(linkOutput, "index.html")),
			).toThrow("Output path leaves the output directory");
		});

		it("allows the site path as the output root", () => {
			const sitePath = makeTempDir("assert-output-site-root");
			expect(() => assertSafeOutputRoot(sitePath, sitePath)).not.toThrow();
		});

		it("throws when a site path above the output root is a symbolic link", () => {
			const sitePath = makeTempDir("assert-output-parent-site");
			const outside = makeTempDir("assert-output-parent-out");
			fs.symlinkSync(outside, path.join(sitePath, "build"));
			expect(() =>
				assertSafeOutputRoot(sitePath, path.join(sitePath, "build", "html")),
			).toThrow("Output path leaves the output directory");
		});

		it("throws when an output path component is a symbolic link", () => {
			const output = makeTempDir("assert-output-nested");
			const outside = makeTempDir("assert-output-nested-out");
			fs.symlinkSync(outside, path.join(output, "docs"));
			expect(() =>
				assertInsideOutput(output, path.join(output, "docs", "index.html")),
			).toThrow("Output path leaves the output directory");
		});
	});

	describe("isSafeCacheDirectory", () => {
		it("allows a missing cache directory and a real cache directory", () => {
			const sitePath = makeTempDir("safe-cache");
			const cachePath = path.join(sitePath, ".cache");
			expect(isSafeCacheDirectory(sitePath, cachePath)).toBe(true);
			fs.mkdirSync(cachePath);
			expect(isSafeCacheDirectory(sitePath, cachePath)).toBe(true);
		});

		it("rejects a cache directory that is a symbolic link", () => {
			const sitePath = makeTempDir("safe-cache-link");
			const outside = makeTempDir("safe-cache-out");
			const cachePath = path.join(sitePath, ".cache");
			fs.symlinkSync(outside, cachePath);
			expect(isSafeCacheDirectory(sitePath, cachePath)).toBe(false);
		});
	});

	describe("removeSymbolicLink", () => {
		it("removes a symbolic link and leaves a regular file", () => {
			const dir = makeTempDir("remove-link");
			const target = path.join(dir, "target.txt");
			const link = path.join(dir, "link.txt");
			const file = path.join(dir, "file.txt");
			fs.writeFileSync(target, "target");
			fs.writeFileSync(file, "file");
			fs.symlinkSync(target, link);

			removeSymbolicLink(link);
			removeSymbolicLink(file);
			removeSymbolicLink(path.join(dir, "missing.txt"));

			expect(fs.existsSync(link)).toBe(false);
			expect(fs.readFileSync(file, "utf8")).toBe("file");
			expect(fs.readFileSync(target, "utf8")).toBe("target");
		});
	});

	describe("toPosixPath", () => {
		it("converts OS separators to posix separators", () => {
			expect(toPosixPath(["a", "b", "c"].join(path.sep))).toBe("a/b/c");
		});
	});
});
