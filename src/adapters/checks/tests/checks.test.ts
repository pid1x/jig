import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createCommandCheckRunner } from "../index.js";

const workdir = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-checks-"));
  await writeFile(path.join(dir, "marker.txt"), "in the checkout");
  return dir;
};

describe("command check runner", () => {
  it("passes when the command exits 0, running it in the checkout", async () => {
    const checks = createCommandCheckRunner({ command: "cat marker.txt" });

    expect(await checks.run(await workdir())).toEqual({
      passed: true,
      output: "in the checkout",
    });
  });

  it("fails with stdout and stderr when the command exits non-zero", async () => {
    const checks = createCommandCheckRunner({
      command: "echo 'lint ok'; echo '1 test failed' >&2; exit 3",
    });

    const result = await checks.run(await workdir());

    expect(result.passed).toBe(false);
    expect(result.output).toContain("lint ok");
    expect(result.output).toContain("1 test failed");
  });

  it("keeps only the end of long output, where failures are reported", async () => {
    const checks = createCommandCheckRunner({
      command: "seq 1 5000; echo 'the failure'; exit 1",
      maxOutput: 100,
    });

    const { output } = await checks.run(await workdir());

    expect(output).toHaveLength(100);
    expect(output.endsWith("4999\n5000\nthe failure")).toBe(true);
  });

  it("rejects when the checkout does not exist", async () => {
    const checks = createCommandCheckRunner({ command: "true" });

    await expect(
      checks.run(path.join(await workdir(), "missing"))
    ).rejects.toThrow(/ENOENT/);
  });
});
