import { describe, expect, it } from "vitest";
import { findTemplateFile } from "../src/template-files.js";
import { loadTemplateFiles } from "./test-helpers.js";

describe("findTemplateFile", () => {
	it("should get the file without extension", () => {
		const file = findTemplateFile(
			loadTemplateFiles("../docula/test/fixtures/template-example/"),
			"home",
		);
		expect(file).toBe("home.hbs");
	});

	it("should not get the file without extension", () => {
		const file = findTemplateFile(
			loadTemplateFiles("../docula/test/fixtures/template-example/"),
			"foo",
		);
		expect(file).toBe(undefined);
	});
});
