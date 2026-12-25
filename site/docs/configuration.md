---
title: Configuration
order: 3
---

# Configuration

Docula supports three config formats: TypeScript (`docula.config.ts`), ESM JavaScript (`docula.config.mjs`), and JSON (`docula.config.json`). TypeScript gives you type safety; JSON is the only format the [standalone binary](https://github.com/jaredwray/docula#standalone-binary) can read. When multiple are present in the same site, the priority is `.ts` → `.mjs` → `.json`.

## Initializing with TypeScript

When you run `npx docula init`, docula automatically detects TypeScript projects by checking for a `tsconfig.json` in the current directory. If found, it generates a `docula.config.ts` file. Otherwise, it generates `docula.config.mjs`.

You can also explicitly choose:

```bash
npx docula init --typescript   # Force TypeScript config
npx docula init --javascript   # Force JavaScript config
```

The TypeScript config provides full type support:

```typescript
import type { DoculaOptions } from 'docula';

export const options: Partial<DoculaOptions> = {
  templatePath: './template',
  output: './site/dist',
  sitePath: './site',
  githubPath: 'your-username/your-repo',
  siteTitle: 'My Project',
  siteDescription: 'Project description',
  siteUrl: 'https://your-site.com',
  themeMode: 'light', // or 'dark' — defaults to system preference if omitted
  googleTagManager: 'GTM-XXXXXX', // or 'G-XXXXXXXXXX' for GA4
  // To target a Google Tag Manager environment, also set:
  // googleTagManagerAuth: 'abc123',
  // googleTagManagerEnv: 'env-3',
  homeUrl: '/', // logo links to this URL instead of baseUrl
  baseUrl: '/docs', // host under a subpath
  autoReadme: true, // use project root README.md as the home page
  docsPath: '', // place docs at the output root
  apiPath: 'api',
  changelogPath: 'changelog',
};
```

## Using Lifecycle Hooks with TypeScript

You can add typed lifecycle hooks to your config:

```typescript
import type { DoculaConsole, DoculaOptions } from 'docula';

export const options: Partial<DoculaOptions> = {
  siteTitle: 'My Project',
  // ... other options
};

export const onPrepare = async (config: DoculaOptions, console: DoculaConsole): Promise<void> => {
  // Runs before the build process
  console.info(`Building ${config.siteTitle}...`);
};
```

## Manipulating Release Changelog Entries

The `onReleaseChangelog` hook lets you modify, filter, or transform GitHub release entries before they are merged with file-based changelog entries and rendered. This is useful for cleaning up release notes, filtering out unwanted releases, or customizing tags.

```typescript
import type { DoculaChangelogEntry, DoculaConsole, DoculaOptions } from 'docula';

export const options: Partial<DoculaOptions> = {
  githubPath: 'your-username/your-repo',
  enableReleaseChangelog: true,
};

export const onReleaseChangelog = (entries: DoculaChangelogEntry[], console: DoculaConsole): DoculaChangelogEntry[] => {
  console.info(`Processing ${entries.length} release entries...`);
  return entries
    // Filter out pre-releases
    .filter(entry => entry.tag !== 'Pre-release')
    // Customize titles
    .map(entry => ({
      ...entry,
      title: entry.title.replace(/^v/, 'Version '),
    }));
};
```

Each `DoculaChangelogEntry` has these fields you can read or modify:

| Field | Type | Description |
|-------|------|-------------|
| `title` | `string` | Entry title (from release name or tag) |
| `date` | `string` | Date string (YYYY-MM-DD) |
| `formattedDate` | `string` | Localized display date |
| `tag` | `string?` | Badge label (e.g., "Release", "Pre-release") |
| `tagClass` | `string?` | CSS class derived from tag |
| `slug` | `string` | URL-friendly identifier |
| `content` | `string` | Raw markdown content |
| `generatedHtml` | `string` | Rendered HTML |
| `preview` | `string` | Auto-generated preview HTML for the changelog index (300-500 chars, paragraph-aware, headings and images stripped) |
| `previewImage` | `string?` | Image URL displayed above the preview on the changelog listing page (set via front matter) |
| `urlPath` | `string` | Output file path |
| `description` | `string?` | SEO description for the entry page (set via front matter or AI enrichment) |
| `keywords` | `string[]?` | SEO keywords for the entry page (set via front matter or AI enrichment) |
| `ogTitle` | `string?` | OpenGraph title override (set via front matter or AI enrichment) |
| `ogDescription` | `string?` | OpenGraph description override (set via front matter or AI enrichment) |

The hook can be synchronous or async. If the hook throws an error, it is logged and the unmodified entries are used.

## Cleaning Up the Auto README

When `autoReadme` is enabled and docula falls back to your project root `README.md` for the home page, the `onAutoReadme` hook lets you transform that markdown before it is rendered. This is useful for stripping a shields/badges banner, removing an "Install" section that doesn't belong on the home page, or rewriting relative links.

```typescript
import type { DoculaConsole, DoculaOptions } from 'docula';

export const options: Partial<DoculaOptions> = {
  autoReadme: true,
};

export const onAutoReadme = (content: string, sourcePath: string, console: DoculaConsole): string => {
  console.info(`Cleaning up README at ${sourcePath}`);
  return content
    // Drop everything from "## Install" up to the next H2
    .replace(/^##\s+Install[\s\S]*?(?=^##\s)/m, '')
    // Rewrite relative links to absolute
    .replace(/\]\(\.\//g, '](https://github.com/your-username/your-repo/blob/main/');
};
```

The hook receives:

| Argument | Type | Description |
|----------|------|-------------|
| `content` | `string` | The resolved README markdown (with a `# name` title prepended if the README had none) |
| `sourcePath` | `string` | Absolute path of the root `README.md` |
| `console` | `DoculaConsole` | Logger (see below) |

The hook can be synchronous or async and must return the new markdown. If the hook throws, the error is logged and the original content is used. The hook only runs when `autoReadme` is enabled and there is no `README.md` in the site directory.

## DoculaConsole Logger

The `onPrepare`, `onReleaseChangelog`, and `onAutoReadme` hooks all receive a `DoculaConsole` instance as their last argument. This provides styled, consistent logging output:

| Method | Description |
|--------|-------------|
| `console.log(message)` | Plain text output |
| `console.info(message)` | Informational message with cyan prefix |
| `console.warn(message)` | Warning message with yellow prefix |
| `console.error(message)` | Error message with red prefix |
| `console.success(message)` | Success message with green prefix |
| `console.step(message)` | Step/progress message with blue prefix |

## Config File Priority

When both config files exist, Docula loads them in this order (first found wins):
1. `docula.config.ts` (TypeScript - takes priority)
2. `docula.config.mjs` (JavaScript)

## Available Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `templatePath` | `string` | `'./template'` | Path to custom template directory |
| `output` | `string` | `'{sitePath}/dist'` | Output directory for built site (defaults to `dist/` inside the site directory) |
| `sitePath` | `string` | `'./site'` | Directory containing site content |
| `githubPath` | `string` | `''` | GitHub repository path (e.g., `'user/repo'`). Optional — when empty, GitHub features are disabled. See [GitHub Integration](/docs/github-integration). |
| `siteTitle` | `string` | `'docula'` | Website title |
| `siteDescription` | `string` | - | Website description |
| `siteUrl` | `string` | - | Website URL |
| `port` | `number` | `3000` | Port for local development server |
| `sections` | `DoculaSection[]` | - | Documentation sections |
| `openApiUrl` | `string \| Array<{ name: string; url: string; order?: number }>` | - | OpenAPI spec for API documentation. Pass a string for a single spec, or an array for multiple specs. Auto-detected if `api/swagger.json` exists. See [API Reference](/docs/api-reference). |
| `enableReleaseChangelog` | `boolean` | `true` | Convert GitHub releases to changelog entries |
| `changelogPerPage` | `number` | `20` | Number of changelog entries to display per page |
| `enableLlmsTxt` | `boolean` | `true` | Generate `llms.txt` and `llms-full.txt` in the build output |
| `enableSearch` | `boolean` | `true` | Generate `search-index.json` and render the search modal (⌘K / Ctrl K) in the modern template. See [Search](/docs/search). |
| `themeMode` | `'light'` \| `'dark'` | - | Override the default theme. By default the site follows the system preference. Set to `'light'` or `'dark'` to use that theme when no user preference is stored. |
| `cookieAuth` | `{ loginUrl: string; logoutUrl?: string; authCheckUrl?: string; authCheckMethod?: string; authCheckUserPath?: string }` | - | Enables cookie-based authentication, which displays a Login/Logout button in the header. See [Cookie Auth](/docs/cookie-auth). |
| `headerLinks` | `Array<{ label: string; url: string; icon?: string }>` | - | Additional links to display in the site header navigation. See [Header Links](/docs/header-links). |
| `homeUrl` | `string` | - | URL for the logo/home link in the header. When set, the logo links to this URL instead of `baseUrl`. Useful when hosting docs under a subpath and the logo should link to the parent site. |
| `baseUrl` | `string` | `''` | Base URL path prefix for all generated paths (e.g., `'/docs'`). When set, all asset and navigation URLs are prefixed with this path. Useful when hosting docs under a subpath of another site. |
| `docsPath` | `string` | `'docs'` | Output subdirectory and URL segment for documentation pages. Set to `''` to place docs at the output root — useful with `baseUrl` to avoid `/docs/docs/` nesting. |
| `apiPath` | `string` | `'api'` | Output subdirectory and URL segment for API reference pages. |
| `changelogPath` | `string` | `'changelog'` | Output subdirectory and URL segment for changelog pages. |
| `googleTagManager` | `string` | - | Google Tag Manager container ID (e.g., `'GTM-XXXXXX'`) or Google Analytics 4 measurement ID (e.g., `'G-XXXXXXXXXX'`). Injects the appropriate tracking script on every page. |
| `googleTagManagerAuth` | `string` | - | Google Tag Manager environment auth token (`gtm_auth`). Applies to GTM container IDs only; requires `googleTagManagerEnv`. |
| `googleTagManagerEnv` | `string` | - | Google Tag Manager environment name (`gtm_preview`), e.g., `'env-3'`. Applies to GTM container IDs only; requires `googleTagManagerAuth`. |
| `autoReadme` | `boolean` | `true` | Automatically use the project root `README.md` as the home page when no `README.md` exists in the site directory. The leading `# Title` heading is stripped from the rendered page to avoid duplicating the site title. Set to `false` to disable this fallback. |
| `allowedAssets` | `string[]` | *(see [Assets & Public Folder](/docs/assets))* | File extensions to copy from `docs/` and `changelog/` to output |

The build rejects a `docsPath`, `apiPath`, or `changelogPath` value that contains a `..` segment. The build accepts a `.` segment and removes that segment from the value.

## Symbolic Links

Docula does not follow symbolic links to the content of your site. The build stops if one of these paths in the site folder is a symbolic link:

- `docs`, `changelog`, or `public`
- A file or a folder in `docs` or `changelog`, unless its name starts with a dot
- `README.md`, `announcement.md`, `variables.css`, `robots.txt`, `llms.txt`, or `llms-full.txt`
- `favicon.ico`, `logo.svg`, `logo.png`, or `logo_horizontal.png`
- `api/swagger.json`, or `swagger.json` in a folder of `api`

The error message gives the path of each link. Replace each link with the file or the folder. If `README.md` is a link to the README of your project, remove the link. The `autoReadme` option then uses that README.
