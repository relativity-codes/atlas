import { describe, test, expect, beforeAll } from "vitest";
import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";

describe("CLI Executable Command Tool", () => {
  const cliBin = path.resolve("./packages/cli/dist/cli.js");

  beforeAll(async () => {
    // Ensure built directories exist
    await fs.mkdir(path.resolve("./.atlas"), { recursive: true });
  });

  test("should set and get config values correctly", () => {
    const setOutput = execSync(`node ${cliBin} config set browser.headless false`).toString();
    expect(setOutput).toContain("Config updated: browser.headless = false");

    const getOutput = execSync(`node ${cliBin} config get browser.headless`).toString();
    expect(getOutput.trim()).toBe("false");
  });

  test("should check and output agent statuses", () => {
    const statusOutput = execSync(`node ${cliBin} agent status`).toString();
    expect(statusOutput).toContain("Local Agent Status:");
    expect(statusOutput).toContain("Navigator Executor:  [ONLINE]");
    expect(statusOutput).toContain("Validator Executor:  [ONLINE]");
  });

  test("should return error for non-existent bug tickets", () => {
    try {
      execSync(`node ${cliBin} bug show BUG-NONE`, { stdio: "pipe" });
      throw new Error("Expected command to fail but it passed");
    } catch (err: any) {
      expect(err.stderr?.toString() || err.message).toContain("Bug ID 'BUG-NONE' not found.");
    }
  });

  test("should execute a workflow run via JSON file and output reports", async () => {
    const workflowFile = path.resolve("./.atlas/tmp-tests/test-workflow.json");
    await fs.mkdir(path.dirname(workflowFile), { recursive: true });

    const testPlan = [
      {
        id: "cli-step-1",
        agent: "navigator",
        tool: "navigate",
        input: { url: "https://example.com" }
      }
    ];

    await fs.writeFile(workflowFile, JSON.stringify(testPlan, null, 2), "utf-8");

    // Execute CLI run
    const runOutput = execSync(`node ${cliBin} run ${workflowFile} --headless`).toString();
    expect(runOutput).toContain("Starting execution run");
    expect(runOutput).toContain("Run complete! Status: COMPLETED");

    // Verify generated report outputs exist
    // Extract run ID from console output
    const match = runOutput.match(/run-\d+/);
    expect(match).not.toBeNull();
    const runId = match![0];

    const excelPath = path.resolve(`./.atlas/runs/${runId}/report.xlsx`);
    const pdfPath = path.resolve(`./.atlas/runs/${runId}/report.pdf`);
    const htmlPath = path.resolve(`./.atlas/runs/${runId}/report.html`);

    const excelExists = await fs.access(excelPath).then(() => true).catch(() => false);
    const pdfExists = await fs.access(pdfPath).then(() => true).catch(() => false);
    const htmlExists = await fs.access(htmlPath).then(() => true).catch(() => false);

    expect(excelExists).toBe(true);
    expect(pdfExists).toBe(true);
    expect(htmlExists).toBe(true);

    // Clean up
    await fs.rm(workflowFile, { force: true });
  }, 60000);
});
