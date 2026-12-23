import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		exclude: ["**/node_modules/**", "**/dist/**"],
		testTimeout: 30000,
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			reporter: [
				"text",
				"json",
				["lcov", { projectRoot: path.resolve(import.meta.dirname, "../..") }],
			],
			exclude: [
				// Type-only module (no executable code).
				"src/types.ts",
			],
			thresholds: {
				statements: 100,
				branches: 100,
				functions: 100,
				lines: 100,
			},
		},
	},
});
