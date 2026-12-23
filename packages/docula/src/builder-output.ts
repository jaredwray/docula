import fs from "node:fs";
import path from "node:path";
import type { DoculaOutputFile } from "@docula/core";
import { assertInsideOutput, isConfinedRegularFile } from "./path-checks.js";

/**
 * A file that a build copies as it is.
 *
 * `path` is relative to the output directory. `source` is relative to the
 * site folder, or to the template folder when `root` is "template". Each path
 * uses "/" as the separator.
 */
export type DoculaOutputCopy = {
	path: string;
	source: string;
	root?: "template";
};

/**
 * A file that a build puts in the output directory. If the file has a source,
 * the build copies the source.
 */
export type DoculaBuildFile = DoculaOutputFile | DoculaOutputCopy;

/**
 * The folders that a build copies files from and writes output files to.
 */
export type DoculaOutputTarget = {
	sitePath: string;
	templatePath: string;
	output: string;
};

/**
 * Tell if the build copies the source of a file.
 */
function hasSource(file: DoculaBuildFile): file is DoculaOutputCopy {
	return file.source !== undefined;
}

/**
 * Tell if a file has the same bytes as the source of the build.
 */
function hasSameContent(filePath: string, sourcePath: string): boolean {
	return (
		fs.existsSync(filePath) &&
		fs.readFileSync(filePath).equals(fs.readFileSync(sourcePath))
	);
}

/**
 * Write the files to the output directory. If two files have the same path,
 * the function writes only the last one. It does not copy a source again when
 * the output file has the same content. The result has each file that the
 * function wrote.
 *
 * This function is the only code that writes to the output directory. It
 * refuses a path that leaves the output directory or that goes through a
 * symbolic link. It also refuses a source that is not safe to copy.
 */
export async function writeOutputFiles(
	target: DoculaOutputTarget,
	files: DoculaBuildFile[],
): Promise<Set<DoculaBuildFile>> {
	const written = new Set<DoculaBuildFile>();
	const filesByPath = new Map(files.map((file) => [file.path, file]));
	for (const file of filesByPath.values()) {
		const filePath = `${target.output}/${file.path}`;
		assertInsideOutput(target.output, filePath);
		if (hasSource(file)) {
			const sourcePath = resolveSourcePath(target, file);
			if (hasSameContent(filePath, sourcePath)) {
				continue;
			}

			await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
			await fs.promises.copyFile(sourcePath, filePath);
		} else {
			await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
			await fs.promises.writeFile(filePath, file.content, "utf8");
		}

		written.add(file);
	}

	return written;
}

/**
 * Give the disk path of a source. The function does the checks again, because
 * the file can change between the load and the write.
 */
function resolveSourcePath(
	target: DoculaOutputTarget,
	file: DoculaOutputCopy,
): string {
	if (file.root === "template") {
		const sourcePath = `${target.templatePath}/${file.source}`;
		if (!fs.lstatSync(sourcePath, { throwIfNoEntry: false })?.isFile()) {
			throw new Error(
				`Source is not a regular file in the template folder: ${file.source}`,
			);
		}

		return sourcePath;
	}

	const sourcePath = `${target.sitePath}/${file.source}`;
	if (!isConfinedRegularFile(sourcePath, target.sitePath)) {
		throw new Error(
			`Source is not a regular file inside the site folder: ${file.source}`,
		);
	}

	return sourcePath;
}
