# @docula/core

The in-memory rendering code of [Docula](https://docula.org). It makes the data and the HTML pages of a documentation site.

You give the site files as text, and you get the result as text. The code of this package does not use the disk or the network.

To build a site from a folder, use the [`docula`](https://www.npmjs.com/package/docula) command.

> The version is below 1.0. A minor version can change the API.

## Install

```bash
pnpm add @docula/core
```

## Make the site data

`createSiteData` reads the Markdown files and returns the documents, the sections, and the changelog entries. This entry point does not load a template engine. Use it if your program has its own pages.

```js
import { createSiteData, defaultSiteOptions } from "@docula/core";

const lastModified = new Date().toISOString();
const options = { ...defaultSiteOptions, siteTitle: "My Project" };

const data = await createSiteData({
  options,
  files: new Map([
    ["README.md", { content: "# Welcome", lastModified }],
    ["docs/start.md", { content: "---\ntitle: Start\n---\n# Start", lastModified }],
  ]),
});

console.log(data.documents?.[0].title); // Start
```

Each key of `files` is a path relative to the site folder, with `/` as the separator.

## Render the HTML pages

`renderSite` renders the site data with your templates. It returns a list of files. Each file has a `path` and its `content`.

```js
import { renderSite } from "@docula/core/html";

const pages = await renderSite({
  data,
  options,
  templates: new Map([
    ["home.hbs", "<h1>{{siteTitle}}</h1>"],
    ["docs.hbs", "<main>{{{generatedHtml}}}</main>"],
  ]),
});

console.log(pages.find((page) => page.path === "index.html")?.content); // <h1>My Project</h1>
```

This package does not include the built-in templates of Docula. They are in the `docula` package.

## License

[MIT](https://github.com/jaredwray/docula/blob/main/LICENSE) © Jared Wray
