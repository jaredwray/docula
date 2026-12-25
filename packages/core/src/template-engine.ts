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
 * reads the partials one time, so make a new one for each build.
 */
export function createTemplateRenderer(
	files: DoculaTemplateFiles,
): DoculaRenderTemplate {
	const ecto = new Ecto({
		engineOptions: {
			// The built-in templates use this helper for the release notes
			handlebars: { unsafeHelpers: ["markdown"] },
			// These two engines get their includes from memory
			ejs: {
				includer: (name: string) => ({ template: findInclude(files, name) }),
			},
			liquid: { templates: Object.fromEntries(files) },
		},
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
			partials: supportsPartials ? partials : undefined,
		});
	};
}

/**
 * Get the text of an EJS include. The name is a path from the template folder.
 * EJS does not tell which file has the include. Thus, a path that is relative
 * to that file must match the end of only one path.
 */
function findInclude(files: DoculaTemplateFiles, name: string): string {
	const file = name
		.replace(/^[./]*\//, "")
		.replace(/(^|\/)([^./]+)$/, "$1$2.ejs");
	const matches = [...files.keys()].filter((key) => key.endsWith(`/${file}`));
	const content = files.get(
		files.has(file) || matches.length !== 1 ? file : matches[0],
	);
	if (content === undefined) {
		throw new Error(
			`The template folder has no single file for the include: ${name}`,
		);
	}

	return content;
}
