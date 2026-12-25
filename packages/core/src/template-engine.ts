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
 * reads the partials one time, so make a new one for each build. An engine
 * that does not accept partials, for example EJS, reads its includes from
 * `templatePath`.
 */
export function createTemplateRenderer(
	files: DoculaTemplateFiles,
	templatePath?: string,
): DoculaRenderTemplate {
	// The built-in templates use the markdown helper for the release notes
	const ecto = new Ecto({
		engineOptions: { handlebars: { unsafeHelpers: ["markdown"] } },
	});
	const extensions = ecto.handlebars.getExtensions();
	const partials: Record<string, string> = {};
	for (const folder of partialFolders) {
		const prefix = `${folder}/`;
		for (const [file, content] of files) {
			const dot = file.lastIndexOf(".");
			if (
				file.startsWith(prefix) &&
				extensions.includes(file.slice(dot + 1).toLowerCase())
			) {
				partials[file.slice(prefix.length, dot)] = content;
			}
		}
	}

	return async (name, data) => {
		const source = files.get(name);
		if (source === undefined) {
			throw new Error(`The template folder has no page template: ${name}`);
		}

		// Ecto refuses the partials if the engine does not accept them
		const engineName = ecto.getEngineByFilePath(name);
		const { supportsPartials } = ecto.getRenderEngine(engineName);
		return ecto.render(source, data, {
			engineName,
			...(supportsPartials ? { partials } : { rootTemplatePath: templatePath }),
		});
	};
}
