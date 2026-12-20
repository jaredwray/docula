import fs from "node:fs";
import path from "node:path";
import { assertInsideOutput } from "./builder-utils.js";

/**
 * A file that a build puts in the output directory.
 *
 * `path` is relative to the output directory and uses "/" as the separator.
 * A file has `content` when the build rendered its text.
 * A file has `source` when the build copies a site file as it is.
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
 * Write the files to the output directory.
 *
 * This function is the only code that writes rendered content. It refuses a
 * path that leaves the output directory or that goes through a symbolic link.
 */
export async function writeOutputFiles(
	output: string,
	files: DoculaOutputFile[],
): Promise<void> {
	for (const file of files) {
		const filePath = `${output}/${file.path}`;
		assertInsideOutput(output, filePath);
		await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
		await ("source" in file
			? fs.promises.copyFile(file.source, filePath)
			: fs.promises.writeFile(filePath, file.content, "utf8"));
	}
}
