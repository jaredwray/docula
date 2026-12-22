// biome-ignore lint/style/noRestrictedImports: this module is the only user of Ecto
import { Ecto } from "ecto";
import { type DoculaTemplateFiles, partialFolders } from "./template-files.js";

/**
 * Render the page template with the given name. The name is a key of the
 * template files.
 */
export type DoculaRenderTemplate = (
	name: string,
	data: Record<string, unknown>,
) => Promise<string>;

/**
 * Make a function that renders the page templates from memory. The function
 * registers the partials one time, so make a new one for each build.
 */
export function createTemplateRenderer(
	files: DoculaTemplateFiles,
): DoculaRenderTemplate {
	const ecto = new Ecto();
	const extensions = ecto.handlebars.getExtensions();
	for (const folder of partialFolders) {
		const prefix = `${folder}/`;
		for (const [file, content] of files) {
			const dot = file.lastIndexOf(".");
			if (
				file.startsWith(prefix) &&
				extensions.includes(file.slice(dot + 1).toLowerCase())
			) {
				ecto.handlebars.engine.registerPartial(
					file.slice(prefix.length, dot),
					content,
				);
			}
		}
	}

	return async (name, data) => {
		const source = files.get(name);
		if (source === undefined) {
			throw new Error(`The template folder has no page template: ${name}`);
		}

		return ecto.render(source, data, ecto.getEngineByFilePath(name));
	};
}
