import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { packages } = JSON.parse(readFileSync(new URL("../../../package-lock.json", import.meta.url), "utf8"));

for (const [name, minimum] of [["node-forge", [1, 5, 0]], ["hono", [4, 13, 26]]]) {
  test(`the workspace lockfile resolves ${name} to patched releases`, () => {
    const copies = Object.entries(packages).filter(([path]) => path.endsWith(`/${name}`));
    assert.ok(copies.length > 0, `Expected to examine ${name} in the lockfile`);
    for (const [path, { version }] of copies) {
      const release = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
      assert.ok(release, `${path}: expected a stable release, got ${version}`);
      const parts = release.slice(1).map(Number);
      const difference = parts.findIndex((part, index) => part !== minimum[index]);
      assert.ok(difference === -1 || parts[difference] > minimum[difference],
        `${path}: ${version} is below ${minimum.join(".")}`);
    }
  });
}
