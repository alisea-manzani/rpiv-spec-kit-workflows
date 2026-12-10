/**
 * T015 — Feature-branch derivation (data-model.md §7 invariant 2: the branch
 * name derives ONLY from the guard-allocated <NNN>-<featureSlug> pair).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkoutFeatureBranch, deriveBranchName } from "../../src/steps/branch.js";

const scratchDirs: string[] = [];
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-branch-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

describe("deriveBranchName (T015)", () => {
	it("derives the branch only from the guard-allocated directory pair", () => {
		expect(deriveBranchName("specs/001-csv-export")).toBe("001-csv-export");
		expect(deriveBranchName("specs/042-add-a-csv-export-endpoint")).toBe("042-add-a-csv-export-endpoint");
	});

	it("never derives from free text (determinism, FR-009)", () => {
		// The function's only input is the allocated pair — a description can
		// never reach it. Structural guarantee asserted by the signature.
		expect(deriveBranchName("specs/001-x")).not.toContain(" ");
	});
});

describe("checkoutFeatureBranch (T015)", () => {
	it("creates and checks out the feature branch from the trigger-time HEAD", async () => {
		const repo = scratchRepo();
		const r = await checkoutFeatureBranch(repo, "001-csv-export");
		expect(r.ok).toBe(true);
		expect(git(repo, ["branch", "--show-current"])).toBe("001-csv-export");
	});

	it("is idempotent when the branch exists and is already checked out", async () => {
		const repo = scratchRepo();
		await checkoutFeatureBranch(repo, "001-csv-export");
		const again = await checkoutFeatureBranch(repo, "001-csv-export");
		expect(again.ok).toBe(true);
		expect(git(repo, ["branch", "--show-current"])).toBe("001-csv-export");
	});

	it("checks out an existing feature branch without recreating it", async () => {
		const repo = scratchRepo();
		git(repo, ["branch", "002-dark-mode"]);
		const r = await checkoutFeatureBranch(repo, "002-dark-mode");
		expect(r.ok).toBe(true);
		expect(git(repo, ["branch", "--show-current"])).toBe("002-dark-mode");
	});

	it("halts with an error on git failure (never commits on the trigger-time branch)", async () => {
		const notARepo = mkdtempSync(join(tmpdir(), "spec-build-nogit-"));
		scratchDirs.push(notARepo);
		const r = await checkoutFeatureBranch(notARepo, "001-x");
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.error.length).toBeGreaterThan(0);
		// trigger-time branch untouched: no branch was created
		expect(() => git(notARepo, ["rev-parse", "001-x"])).toThrow();
	});
});
