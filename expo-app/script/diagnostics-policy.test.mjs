import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../src/diagnostics/policy.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
vm.runInNewContext(compiled, { module, exports: module.exports });
const { shouldAutoReportApiFailure } = module.exports;

test("automatic API reports cover infrastructure failures without reporting user or auth errors", () => {
  assert.equal(shouldAutoReportApiFailure(null), true);
  assert.equal(shouldAutoReportApiFailure(null, true), false);
  assert.equal(shouldAutoReportApiFailure(503), true);
  assert.equal(shouldAutoReportApiFailure(500), true);
  assert.equal(shouldAutoReportApiFailure(429), false);
  assert.equal(shouldAutoReportApiFailure(401), false);
  assert.equal(shouldAutoReportApiFailure(400), false);
});
