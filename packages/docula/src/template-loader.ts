import fs from "node:fs";
import { isConfinedDirectory } from "./path-checks.js";
import { type DoculaTemplateFiles, partialFolders } from "./template-files.js";

/**
 * Read the page templates and the partials of a template folder into a file
 * map. The loader skips a symbolic link in a partial folder.
 */
export function loadTemplateFiles(templatePath: string): DoculaTemplateFiles {
	if (!fs.existsSync(templatePath)) {
		throw new Error(`No template path found at ${templatePath}`);
	}

	const files: DoculaTemplateFiles = new Map();
	for (const name of fs.readdirSync(templatePath)) {
		const filePath = `${templatePath}/${name}`;
		if (isFile(filePath)) {
			files.set(name, fs.readFileSync(filePath, "utf8"));
		}
	}

	for (const folder of partialFolders) {
		if (isConfinedDirectory(`${templatePath}/${folder}`, templatePath)) {
			loadPartials(files, templatePath, folder);
		}
	}

	return files;
}

/**
 * Tell if a path is a file or a link to a file. A link that leads to no file
 * gives `false`.
 */
function isFile(filePath: string): boolean {
	try {
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

function loadPartials(
	files: DoculaTemplateFiles,
	templatePath: string,
	folder: string,
): void {
	for (const entry of fs.readdirSync(`${templatePath}/${folder}`, {
		withFileTypes: true,
	})) {
		const file = `${folder}/${entry.name}`;
		if (entry.isDirectory()) {
			loadPartials(files, templatePath, file);
		} else if (entry.isFile()) {
			files.set(file, fs.readFileSync(`${templatePath}/${file}`, "utf8"));
		}
	}
}
