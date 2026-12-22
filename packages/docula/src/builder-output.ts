import fs from "node:fs";
import path from "node:path";
import { assertInsideOutput, isConfinedRegularFile } from "./builder-utils.js";

/**
 * A file that a build puts in the output directory.
 *
 * `path` is relative to the output directory and uses "/" as the separator.
 * A file has `content` when the build rendered its text.
 * A file has `source` when the build copies a site file as it is. `source` is
 * relative to the site folder and uses "/" as the separator.
 */
export type DoculaOutputFile =
	{ path: string; content: string } | { path: string; source: string };

/**
 * Join path segments into a path that is relative to the output directory.
 * The function removes empty segments, so a leading "/" has no effect.
 */
export function toOutputPath(...segments: string[]): string {
	return segments.join("/").split("/").filter(Boolean).join("/");
}

/**
 * The folders that a build reads site files from and writes output files to.
 */
export type DoculaOutputTarget = { sitePath: string; output: string };

/**
 * Write the files to the output directory.
 *
 * This function is the only code that writes rendered content. It refuses a
 * path that leaves the output directory or that goes through a symbolic link.
 * It also refuses a `source` that is a symbolic link or that leaves the site
 * folder.
 */
export async function writeOutputFiles(
	target: DoculaOutputTarget,
	files: DoculaOutputFile[],
): Promise<void> {
	for (const file of files) {
		const filePath = `${target.output}/${file.path}`;
		assertInsideOutput(target.output, filePath);
		await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
		if ("source" in file) {
			const sourcePath = `${target.sitePath}/${file.source}`;
			if (!isConfinedRegularFile(sourcePath, target.sitePath)) {
				throw new Error(
					`Source is not a regular file inside the site folder: ${file.source}`,
				);
			}

			await fs.promises.copyFile(sourcePath, filePath);
		} else {
			await fs.promises.writeFile(filePath, file.content, "utf8");
		}
	}
}
