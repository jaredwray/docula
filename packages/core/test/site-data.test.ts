import { describe, expect, it } from "vitest";
import { createSiteData } from "../src/site-data.js";
import { defaultSiteOptions } from "../src/site-options.js";
import type { GithubData } from "../src/types.js";
import { makeSiteFiles } from "./test-helpers.js";

const releases = [
	{ tag_name: "v1.0.0", published_at: "2026-01-01T00:00:00Z", body: "One" },
	{ tag_name: "v2.0.0", published_at: "2026-03-01T00:00:00Z", body: "Two" },
];
const github = { releases, contributors: [] } as unknown as GithubData;

describe("createSiteData", () => {
	it("makes the site data from the files and the options", async () => {
		const data = await createSiteData({
			options: { ...defaultSiteOptions, baseUrl: "/base" },
			files: makeSiteFiles({
				"README.md": "# Site",
				"announcement.md": "News",
				"robots.txt": "User-agent: x",
				"llms.txt": "LLMS",
				"llms-full.txt": "LLMS FULL",
				"docs/guide.md": "---\ntitle: Guide\n---\nText",
				"docs/api/users.md": "---\ntitle: Users\n---\nText",
				"docs/images/logo.svg": "<svg/>",
				"changelog/first.md": "---\ntitle: First\ndate: 2026-02-01\n---\nText",
			}),
			favicon: "favicon.ico",
			openApiSpecs: [{ name: "API", url: "/api/swagger.json" }],
		});

		expect(data).toMatchObject({
			siteReadmeContent: "# Site",
			announcementContent: "News",
			robotsTxtOverride: "User-agent: x",
			llmsTxtOverride: "LLMS",
			llmsFullTxtOverride: "LLMS FULL",
			faviconUrl: "/base/favicon.ico",
			docsUrl: "/base/docs",
			apiUrl: "/base/api",
			changelogUrl: "/base/changelog",
			sections: [{ name: "Api", path: "api" }],
			hasReadme: true,
			hasDocuments: true,
			hasFeed: true,
			hasApi: true,
			hasChangelog: true,
			enableSearch: true,
		});
		expect(data.documents?.map((item) => item.title)).toEqual([
			"Guide",
			"Users",
		]);
		expect(data.changelogEntries?.map((item) => item.title)).toEqual(["First"]);
	});

	it("shows no pages and no search for a site without content", async () => {
		const data = await createSiteData({
			options: defaultSiteOptions,
			files: new Map(),
		});

		expect(data).toMatchObject({
			hasReadme: false,
			hasDocuments: false,
			hasFeed: false,
			hasApi: false,
			hasChangelog: false,
			enableSearch: false,
		});
		expect(data.faviconUrl).toBeUndefined();
	});

	it("uses the project README when the site has no README", async () => {
		const data = await createSiteData({
			options: defaultSiteOptions,
			files: new Map(),
			readme: "# Project",
		});

		expect(data).toMatchObject({ hasReadme: true, readmeContent: "# Project" });
	});

	it("sorts the files and the releases by date, with invalid dates last", async () => {
		const data = await createSiteData({
			options: defaultSiteOptions,
			files: makeSiteFiles({
				"changelog/a.md": "---\ntitle: A\ndate: soon\n---\n",
				"changelog/b.md": "---\ntitle: B\ndate: 2026-02-01\n---\n",
				"changelog/c.md": "---\ntitle: C\ndate: later\n---\n",
			}),
			github,
		});

		const titles = data.changelogEntries?.map((item) => item.title) ?? [];
		expect(titles.slice(0, 3)).toEqual(["v2.0.0", "B", "v1.0.0"]);
		expect(titles.slice(3).sort()).toEqual(["A", "C"]);
	});

	it("uses the release entries that the hook gives", async () => {
		const data = await createSiteData({
			options: defaultSiteOptions,
			files: new Map(),
			github,
			onReleaseEntries: async (entries) =>
				entries.filter((entry) => entry.title === "v1.0.0"),
		});

		expect(data.changelogEntries?.map((item) => item.title)).toEqual([
			"v1.0.0",
		]);
	});

	it("ignores the releases when enableReleaseChangelog is false", async () => {
		const data = await createSiteData({
			options: { ...defaultSiteOptions, enableReleaseChangelog: false },
			files: new Map(),
			github,
		});

		expect(data).toMatchObject({ changelogEntries: [], hasChangelog: false });
	});
});
