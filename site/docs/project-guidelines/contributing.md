---
title: Contributing
order: 1
---

# Contributing

Thank you for your help with Docula. A small example that shows the problem helps us test a fix.

Anyone can open an issue. Only maintainers and trusted collaborators can open pull requests.
[Read why Jared changed how he accepts open source contributions](https://jaredwray.com/blog/open-source-contributions).

## How to Contribute

Report suspected vulnerabilities privately. Follow the [security policy](https://github.com/jaredwray/docula/blob/main/SECURITY.md).

For other topics, [search the issues](https://github.com/jaredwray/docula/issues) first.
If someone already reported the problem, add your details there.
Otherwise, [open an issue](https://github.com/jaredwray/docula/issues/new/choose).

- **Report a bug.** Give the package and runtime versions. Include the smallest example or steps that reproduce the problem. Tell us what you expected and what happened. Include the command, a small source file, and the relevant site configuration.
- **Request a feature.** Describe your goal, what you tried, and where the current behavior falls short. Show the result you need.
- **Improve the documentation.** Link to the page or section. Suggest a correction.
- **Share a diagnosis.** Add a possible cause or a test that fails. You do not need to prepare a patch.
- **Verify a fix.** Run the example again. Tell us which version you tested and what happened.

Remove credentials and private data from all examples and logs.

We credit contributors in issues, pull requests, and release notes. We usually release fixes and features once a month.

## Pull Requests for Collaborators

1. Create a branch for the change.
2. Use a Node.js version that meets the requirement in `package.json`.
3. Run `pnpm install`.
4. Run `pnpm test` for Biome and Vitest. Docula requires 100% code coverage.
5. For a bug fix, check that the test fails before the fix and passes afterward.
6. Open a pull request. Link the relevant issue. Explain the change and how you verified it.
7. Address review feedback. Resolve conflicts. Make sure all required checks pass before merge.

## Workspace packages

The repository uses a pnpm workspace. The `docula` package is in `packages/docula/`.
The `@docula/core` package is in `packages/core/`. It has the in-memory rendering code.
Each package has its own version. The release workflow stages only the versions that npm does not have.
The root commands `pnpm build` and `pnpm test` run the scripts in each workspace package.
To build one package, run `pnpm --filter <package-name> build`.

### Add a package

1. Create a directory under `packages/`.
2. Add a `package.json` with a unique package name.
3. Add the `build` and `test` scripts that the package needs.
4. Use `workspace:*` for dependencies on other packages in this repository.
5. Run `pnpm install` from the repository root to update the shared lockfile.

If the package uses a linter, define `lint` and `lint:ci`. The `lint:ci` script checks files without edits.

# Code of Conduct

Please follow our [Code of Conduct](https://github.com/jaredwray/docula/blob/main/CODE_OF_CONDUCT.md) in all project discussions.
