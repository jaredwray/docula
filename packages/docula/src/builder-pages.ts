import { Writr, type WritrOptions } from "writr";
import {
	generateSidebarItems,
	toDocsRelativePath,
} from "./builder-documents.js";
import { resolveJsonLd, resolveOpenGraphData } from "./builder-seo.js";
import { toOutputPath } from "./builder-utils.js";
import type { DoculaRenderTemplate } from "./template-engine.js";
import type { DoculaData, DoculaOutputFile } from "./types.js";

const writrOptions: WritrOptions = {
	throwOnEmitError: false,
	throwOnEmptyListeners: false,
};

export async function renderIndexPage(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (data.templates) {
		let content: string | undefined;

		if (!data.hasDocuments) {
			content = await renderReadmeSection(data);
		}

		const announcement = await renderAnnouncementSection(data);

		const readmeMeta = data.readmeMetadata;
		const indexContent = await renderTemplate(data.templates.home, {
			...data,
			content,
			announcement,
			description: readmeMeta?.description ?? data.siteDescription,
			keywords: readmeMeta?.keywords,
			...resolveOpenGraphData(data, "/", readmeMeta),
			jsonLd: resolveJsonLd("home", data, "/"),
		});
		return [{ path: "index.html", content: indexContent }];
	}

	throw new Error("No templates found");
}

export async function renderDocsHomePage(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (!data.templates?.docPage) {
		throw new Error("No docPage template found for docs home page");
	}

	if (!data.documents?.length) {
		throw new Error("No documents found for docs home page");
	}

	const firstDocument = data.documents[0];

	if (!data.sidebarItems) {
		data.sidebarItems = generateSidebarItems(data);
	}

	let editPageDocUrl: string | undefined;
	if (data.editPageUrl) {
		editPageDocUrl = `${data.editPageUrl}/${toDocsRelativePath(firstDocument.documentPath)}`;
	}

	const documentContent = await renderTemplate(data.templates.docPage, {
		...data,
		...firstDocument,
		editPageDocUrl,
		...resolveOpenGraphData(data, "/", firstDocument),
		jsonLd: resolveJsonLd("docs", data, "/", firstDocument),
	});
	return [{ path: "index.html", content: documentContent }];
}

export async function renderReadmeSection(data: DoculaData): Promise<string> {
	let htmlReadme = "";
	if (data.readmeContent !== undefined) {
		// Strip leading h1 heading so the rendered single-page does not
		// duplicate the site title already present in the <title> tag.
		const content = data.readmeContent.replace(/^\s*#\s+[^\r\n]*[\r\n]*/, "");
		htmlReadme = await new Writr(content, writrOptions).render();
	} else if (data.siteReadmeContent !== undefined) {
		htmlReadme = await new Writr(data.siteReadmeContent, writrOptions).render();
	}

	return htmlReadme;
}

export async function renderAnnouncementSection(
	data: DoculaData,
): Promise<string | undefined> {
	if (data.announcementContent !== undefined) {
		return new Writr(data.announcementContent, writrOptions).render();
	}

	return undefined;
}

export async function renderDocsPages(
	renderTemplate: DoculaRenderTemplate,
	data: DoculaData,
): Promise<DoculaOutputFile[]> {
	if (data.templates && data.documents?.length) {
		const documentsTemplate = data.templates.docPage ?? "docs";
		data.sidebarItems = generateSidebarItems(data);

		const promises = data.documents.map(
			async (document): Promise<DoculaOutputFile> => {
				let editPageDocUrl: string | undefined;
				if (data.editPageUrl) {
					editPageDocUrl = `${data.editPageUrl}/${toDocsRelativePath(document.documentPath)}`;
				}

				const docPageUrl = document.urlPath.replace(/\/index\.html$/, "/");
				const documentContent = await renderTemplate(documentsTemplate, {
					...data,
					...document,
					editPageDocUrl,
					...resolveOpenGraphData(data, docPageUrl, document),
					jsonLd: resolveJsonLd("docs", data, docPageUrl, document),
				});
				return {
					path: toOutputPath(document.urlPath),
					content: documentContent,
				};
			},
		);
		return Promise.all(promises);
	}

	throw new Error("No templates found");
}
