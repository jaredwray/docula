import { Writr, type WritrOptions } from "writr";
import type { DoculaOptions } from "./options.js";
import {
	type DoculaSiteFile,
	type DoculaSiteFiles,
	listFilesInDirectory,
} from "./site-files.js";
import type { DoculaData, DoculaDocument, DoculaSection } from "./types.js";

const writrOptions: WritrOptions = {
	throwOnEmitError: false,
	throwOnEmptyListeners: false,
};

function parseDocumentData(
	filePath: string,
	file: DoculaSiteFile,
	options: DoculaOptions,
): DoculaDocument {
	const documentContent = file.content;
	const writr = new Writr(documentContent, writrOptions);
	const matterData = writr.frontMatter;
	let markdownContent = writr.body;
	markdownContent = markdownContent.replace(/^# .*\n/, "");

	// Detect file extension to determine if it's MDX or MD
	/* v8 ignore next -- @preserve */
	const isMdx = filePath.endsWith(".mdx");
	/* v8 ignore next -- @preserve */
	const fileExtension = isMdx ? ".mdx" : ".md";

	// Build urlPath relative to the source docs/ folder, then prefix with configured docsPath
	const rootedPath = `/${filePath}`;
	const relativePath = rootedPath.slice(rootedPath.lastIndexOf("/docs/") + 6); // strip "/docs/"
	const docsPrefix = options.docsPath ? `/${options.docsPath}` : "";
	let urlPath = `${docsPrefix}/${relativePath}`.replace(
		fileExtension,
		"/index.html",
	);
	const isRoot = !relativePath.includes("/");
	if (isRoot) {
		if (relativePath === "index.md" || relativePath === "index.mdx") {
			urlPath = `${docsPrefix}/${relativePath}`.replace(fileExtension, ".html");
		}
	}

	// Only insert a TOC heading when the page has multiple sections.
	// Place it just before the first ## heading so intro content is preserved.
	if (!hasTableOfContents(markdownContent)) {
		const h2Matches = markdownContent.match(/^## /gm);
		if (h2Matches && h2Matches.length >= 2) {
			const firstH2 = markdownContent.search(/^## /m);
			markdownContent = `${markdownContent.slice(0, firstH2)}## Table of Contents\n\n${markdownContent.slice(firstH2)}`;
		}
	}

	return {
		title: matterData.title,

		navTitle: matterData.navTitle ?? matterData.title,

		description: matterData.description ?? "",

		order: matterData.order ?? undefined,

		section: matterData.section ?? undefined,

		keywords: matterData.keywords ?? [],
		ogTitle: matterData.ogTitle ?? undefined,
		ogDescription: matterData.ogDescription ?? undefined,
		ogImage: matterData.ogImage ?? undefined,
		content: documentContent,
		markdown: markdownContent,
		generatedHtml: new Writr(markdownContent, writrOptions).renderSync({
			toc: true,
			mdx: isMdx,
		}),
		documentPath: filePath,
		urlPath,
		isRoot,
		lastModified: file.lastModified.split("T")[0],
	};
}

export function getDocuments(
	files: DoculaSiteFiles,
	doculaData: DoculaData,
	options: DoculaOptions,
): DoculaDocument[] {
	// Get top level documents
	let documents = getDocumentInDirectory(files, "docs", options);

	// Get all sections and parse them
	doculaData.sections = getSections(files, options);

	// Get all documents in each section
	for (const section of doculaData.sections) {
		const sectionDocuments = getDocumentInDirectory(
			files,
			`docs/${section.path}`,
			options,
		);
		documents = [...documents, ...sectionDocuments];
	}

	return documents;
}

function getDocumentInDirectory(
	files: DoculaSiteFiles,
	directory: string,
	options: DoculaOptions,
): DoculaDocument[] {
	const documents: DoculaDocument[] = [];
	for (const [filePath, file] of listFilesInDirectory(files, directory)) {
		documents.push(parseDocumentData(filePath, file, options));
	}

	// Sort the documents by order
	documents.sort(
		(a, b) => (a.order ?? documents.length) - (b.order ?? documents.length),
	);

	return documents;
}

export function getSections(
	files: DoculaSiteFiles,
	doculaOptions: DoculaOptions,
): DoculaSection[] {
	// A section is a folder in `docs` that has one document or more.
	const sectionPaths = new Set<string>();
	for (const filePath of files.keys()) {
		const match = /^docs\/([^/]+)\/[^/]+$/.exec(filePath);
		if (match) {
			sectionPaths.add(match[1]);
		}
	}

	const sections: DoculaSection[] = [];
	for (const sectionPath of sectionPaths) {
		const section: DoculaSection = {
			name: sectionPath
				.replaceAll("-", " ")
				.replaceAll(/\b\w/g, (l) => l.toUpperCase()),
			path: sectionPath,
		};

		mergeSectionWithOptions(section, doculaOptions);

		sections.push(section);
	}

	// Sort the sections by order
	sections.sort(
		(a, b) => (a.order ?? sections.length) - (b.order ?? sections.length),
	);

	return sections;
}

/**
 * Return the path of a document relative to the `docs` folder.
 */
export function toDocsRelativePath(documentPath: string): string {
	return documentPath.replace(/^docs\//, "");
}

export function mergeSectionWithOptions(
	section: DoculaSection,
	options: DoculaOptions,
): DoculaSection {
	if (options.sections) {
		const sectionOptions = options.sections.find(
			(sectionOption) => sectionOption.path === section.path,
		);

		if (sectionOptions) {
			section.name = sectionOptions.name;
			section.order = sectionOptions.order;
			section.path = sectionOptions.path;
		}
	}

	return section;
}

export function generateSidebarItems(data: DoculaData): DoculaSection[] {
	let sidebarItems: DoculaSection[] = (data.sections ?? []).map((section) => ({
		...section,
		children: section.children ? [...section.children] : undefined,
	}));

	for (const document of data.documents ?? []) {
		if (document.isRoot) {
			sidebarItems.unshift({
				path: `${data.baseUrl}${document.urlPath.replace("index.html", "")}`,
				name: document.navTitle,
				order: document.order,
			});
		} else {
			const relativeFilePath = toDocsRelativePath(document.documentPath);
			const sectionPath = relativeFilePath.slice(
				0,
				Math.max(0, relativeFilePath.lastIndexOf("/")),
			);
			const documentSection = document.section ?? sectionPath;

			const sectionIndex = sidebarItems.findIndex(
				(section) => section.path === documentSection,
			);

			if (sectionIndex === -1) {
				continue;
			}

			sidebarItems[sectionIndex].children ??= [];

			sidebarItems[sectionIndex].children.push({
				path: `${data.baseUrl}${document.urlPath.replace("index.html", "")}`,
				name: document.navTitle,
				order: document.order,
			});
		}
	}

	// Sort the sidebarItems children
	sidebarItems = sidebarItems.map((section) => {
		if (section.children) {
			const { children } = section;
			children.sort(
				(a, b) => (a.order ?? children.length) - (b.order ?? children.length),
			);
		}

		return section;
	});

	// Sort the sidebarItems
	sidebarItems.sort(
		(a, b) =>
			(a.order ?? sidebarItems.length) - (b.order ?? sidebarItems.length),
	);

	return sidebarItems;
}

export function hasTableOfContents(markdown: string): boolean {
	const normalized = markdown.replace(/\r\n/g, "\n");
	const atxHeading = /^#{1,6}\s*(table of contents|toc)\s*$/im;
	const setextHeading = /^(table of contents|toc)\s*\n[-=]{2,}\s*$/im;
	const htmlHeading = /<h[1-6][^>]*>\s*(table of contents|toc)\s*<\/h[1-6]>/i;

	return (
		atxHeading.test(normalized) ||
		setextHeading.test(normalized) ||
		htmlHeading.test(normalized)
	);
}
