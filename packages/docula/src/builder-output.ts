import fs from "node:fs";
import path from "node:path";
import { assertInsideOutput, isConfinedRegularFile } from "./path-checks.js";
import type { DoculaOutputCopy, DoculaOutputFile } from "./types.js";

/**
 * The folders that a build copies files from and writes output files to.
 */
export type DoculaOutputTarget = {
	sitePath: string;
	templatePath: string;
	output: string;
};

/**
 * Write the files to the output directory in the sequence of the list. The
 * result has each file that the function wrote.
 *
 * This function is the only code that writes to the output directory. It
 * refuses a path that leaves the output directory or that goes through a
 * symbolic link. It also refuses a source that is not safe to copy.
 */
export async function writeOutputFiles(
	target: DoculaOutputTarget,
	files: DoculaOutputFile[],
): Promise<Set<DoculaOutputFile>> {
	const written = new Set<DoculaOutputFile>();
	for (const file of files) {
		const filePath = `${target.output}/${file.path}`;
		assertInsideOutput(target.output, filePath);
		if ("source" in file) {
			if (file.unchanged && fs.existsSync(filePath)) {
				continue;
			}

			const sourcePath = resolveSourcePath(target, file);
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
