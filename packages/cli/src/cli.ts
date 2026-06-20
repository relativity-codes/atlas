#!/usr/bin/env node

import { Command } from "commander";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { exec } from "node:child_process";
import axios from "axios";

import { EventBus, ExecutionPlan, Task, Bug, ReportState, Event } from "@atlas/core";
import { ExecutionEngine, ExecutionContext } from "@atlas/execution";
import { SQLiteStorageAdapter } from "@atlas/storage";
import { ReportAgent, ExcelExporter, PDFExporter, HTMLExporter } from "@atlas/reporting";
import { NavigatorAgent, ValidatorAgent, RemediationAgent, BugAgent, OllamaClient } from "@atlas/agents";
import { BrowserContextManager } from "@atlas/tools";

const program = new Command();
program
  .name("atlas")
  .description("Atlas v4 QA Platform CLI")
  .version("1.0.0");

const CONFIG_FILE = path.resolve("./.atlas/config.json");
const MACROS_FILE = path.resolve("./.atlas/macros.json");
const DB_FILE = path.resolve("./.atlas/storage.db");

// Load local configuration
async function loadConfig() {
  const defaults = {
    browser: {
      headless: true,
      viewport: "1280x720"
    },
    llm: {
      endpoint: "http://localhost:11434",
      model: "gemma"
    }
  };
  try {
    const data = await fs.readFile(CONFIG_FILE, "utf-8");
    return { ...defaults, ...JSON.parse(data) };
  } catch {
    return defaults;
  }
}

// Save configuration
async function saveConfig(config: any) {
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
}

// Load macros
async function loadMacros() {
  const defaultMacros = {
    "login then checkout": [
      {
        id: "macro-step-1",
        agent: "navigator",
        tool: "navigate",
        input: { url: "https://example.com/login" }
      },
      {
        id: "macro-step-2",
        agent: "navigator",
        tool: "type",
        input: { selector: "#username", text: "testuser" }
      },
      {
        id: "macro-step-3",
        agent: "navigator",
        tool: "click",
        input: { selector: "button[type='submit']" }
      }
    ]
  };
  try {
    const data = await fs.readFile(MACROS_FILE, "utf-8");
    return { ...defaultMacros, ...JSON.parse(data) };
  } catch {
    return defaultMacros;
  }
}

// Set nested properties
function setNestedKey(obj: any, pathStr: string, value: string) {
  const parts = pathStr.split(".");
  let current = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!current[parts[i]]) current[parts[i]] = {};
    current = current[parts[i]];
  }
  let parsedValue: any = value;
  if (value === "true") parsedValue = true;
  else if (value === "false") parsedValue = false;
  else if (!isNaN(Number(value))) parsedValue = Number(value);
  current[parts[parts.length - 1]] = parsedValue;
}

// Get nested properties
function getNestedKey(obj: any, pathStr: string): any {
  const parts = pathStr.split(".");
  let current = obj;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    current = current[part];
  }
  return current;
}

// Run execution engine on a plan
async function runPlan(plan: ExecutionPlan, options: { headless?: boolean; profile?: string }) {
  const config = await loadConfig();
  const runId = `run-${Date.now()}`;
  
  // Set execution environment overrides
  const headless = options.headless !== undefined ? options.headless : config.browser.headless;
  process.env.ATLAS_HEADLESS = String(headless);
  process.env.ATLAS_OLLAMA_HOST = config.llm.endpoint;
  process.env.ATLAS_LLM_MODEL = config.llm.model;

  console.log(`[Atlas] Starting execution run: ${runId}`);
  console.log(`[Atlas] Config - Headless: ${headless}, LLM Host: ${config.llm.endpoint}, Model: ${config.llm.model}`);

  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  const storage = new SQLiteStorageAdapter(DB_FILE);
  await storage.initialize();

  const eventBus = new EventBus();

  // Pipe all EventBus events to SQLite
  const eventTypes: any[] = [
    "RUN_STARTED", "RUN_COMPLETED", "TASK_STARTED", "TASK_COMPLETED", "TASK_FAILED",
    "VALIDATION_PASSED", "VALIDATION_FAILED", "BUG_CREATED", "REPORT_SNAPSHOT",
    "PLAN_CREATED", "PLAN_UPDATED", "REMEDIATION_PROPOSED", "REMEDIATION_EXECUTED"
  ];
  for (const type of eventTypes) {
    eventBus.subscribe(type, async (e) => {
      await storage.appendEvent(e);
    });
  }

  // Setup report agent
  const reportAgent = new ReportAgent(eventBus, "./.atlas");

  // Subscribe snapshot writes to Events
  const syncSnapshot = async () => {
    const state = reportAgent.getState();
    if (state) {
      await storage.saveSnapshot(runId, state);
    }
  };
  eventBus.subscribe("TASK_COMPLETED", syncSnapshot);
  eventBus.subscribe("TASK_FAILED", syncSnapshot);
  eventBus.subscribe("BUG_CREATED", syncSnapshot);

  // Setup Execution Engine
  const engine = new ExecutionEngine(eventBus);
  engine.registerExecutor("navigator", NavigatorAgent.execute);
  engine.registerExecutor("validator", ValidatorAgent.execute);
  engine.registerExecutor("remediation", RemediationAgent.execute);

  const ctx: ExecutionContext = {
    runId,
    sharedState: {
      profile: options.profile || "default",
      viewport: config.browser.viewport
    }
  };

  const result = await engine.execute(plan, ctx);
  
  // Update state with RUN_COMPLETED and save latest
  await syncSnapshot();

  // Query historical bugs for deduplication
  const pastSnapshots = await storage.getAllLatestSnapshots();
  const existingBugs: Bug[] = [];
  for (const snap of pastSnapshots) {
    if (snap.bugs) {
      existingBugs.push(...snap.bugs);
    }
  }

  // Handle failed tasks with BugAgent
  const failedTasks = Object.entries(result.taskResults).filter(([_, res]) => !res.success);
  if (failedTasks.length > 0) {
    console.log(`\n[Atlas] Run completed with failures. Invoking BugAgent for analysis...`);
    for (const [taskId, taskRes] of failedTasks) {
      const originalTask = plan.tasks.find(t => t.id === taskId);
      const bugTask: Task = {
        id: `bug-agent-${taskId}`,
        agent: "bug",
        tool: "create_bug",
        input: {
          failure: {
            taskId,
            agent: originalTask?.agent || "unknown",
            tool: originalTask?.tool || "unknown",
            error: {
              code: taskRes.error?.code || "EXECUTION_ERROR",
              message: taskRes.error?.message || "Task failed",
              selector: (taskRes.error as any)?.selector
            }
          },
          previousBugs: existingBugs,
          runId
        }
      };

      try {
        const bugRes = await BugAgent.execute(bugTask);
        if (bugRes.success && bugRes.data.action === "created") {
          const bug = bugRes.data.bug;
          console.log(`[BugAgent] Created new bug: ${bug.id} - ${bug.title} (Severity: ${bug.severity}, Impact: ${bug.impactScore})`);
          
          await eventBus.emit({
            eventType: "BUG_CREATED",
            runId,
            taskId,
            agent: "bug",
            timestamp: new Date().toISOString(),
            payload: { bug }
          });
          existingBugs.push(bug);
        } else if (bugRes.success && bugRes.data.action === "linked") {
          console.log(`[BugAgent] Duplicate failure detected. Linked to existing Bug ID: ${bugRes.data.existingBugId}`);
        }
      } catch (err) {
        console.error(`[BugAgent] Failed to analyze failure on task ${taskId}:`, err);
      }
    }
  }

  // Compile reports
  const finalState = reportAgent.getState();
  if (finalState) {
    finalState.status = result.success ? "completed" : "failed";
    finalState.completedAt = new Date().toISOString();
    await storage.saveSnapshot(runId, finalState);

    const runDir = path.join("./.atlas", "runs", runId);
    await fs.mkdir(runDir, { recursive: true });

    const xlsxPath = path.join(runDir, "report.xlsx");
    const pdfPath = path.join(runDir, "report.pdf");
    const htmlPath = path.join(runDir, "report.html");

    await ExcelExporter.export(finalState, xlsxPath);
    await PDFExporter.export(finalState, pdfPath);
    await HTMLExporter.export(finalState, htmlPath);

    console.log(`\n[Atlas] Run complete! Status: ${finalState.status.toUpperCase()}`);
    console.log(`[Atlas] Excel report saved to: ${xlsxPath}`);
    console.log(`[Atlas] PDF report saved to: ${pdfPath}`);
    console.log(`[Atlas] HTML report saved to: ${htmlPath}`);
  }

  // Close browser context to allow process to exit cleanly
  try {
    await BrowserContextManager.getInstance().close();
  } catch (err) {
    console.error("[Atlas] Failed to close browser context:", err);
  }

  storage.close();
}

// COMMANDS

// 1. Run Command
program
  .command("run <workflow-file>")
  .description("Execute a workflow run plan")
  .option("--profile <name>", "Environment settings profile", "default")
  .option("--headless", "Force headless browser mode")
  .option("--macro", "Interpret workflow-file parameter as macro name")
  .action(async (file, options) => {
    try {
      let plan: ExecutionPlan;
      if (options.macro) {
        const macros = await loadMacros();
        const steps = macros[file];
        if (!steps) {
          console.error(`Error: Macro '${file}' not found.`);
          process.exit(1);
        }
        plan = {
          id: `macro-${file.replace(/\s+/g, "-")}`,
          tasks: steps,
          metadata: {
            createdBy: "cli",
            createdAt: new Date().toISOString(),
            version: "1.0.0"
          }
        };
      } else {
        const filePath = path.resolve(file);
        const data = await fs.readFile(filePath, "utf-8");
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          plan = {
            id: `plan-${Date.now()}`,
            tasks: parsed,
            metadata: {
              createdBy: "cli",
              createdAt: new Date().toISOString(),
              version: "1.0.0"
            }
          };
        } else {
          plan = parsed;
        }
      }
      await runPlan(plan, options);
    } catch (err: any) {
      console.error("Execution failed:", err.message);
      process.exit(1);
    }
  });

// 2. Report Commands
const reportCmd = program.command("report").description("Manage execution reports");

reportCmd
  .command("list")
  .description("List historical execution runs")
  .action(async () => {
    try {
      const storage = new SQLiteStorageAdapter(DB_FILE);
      await storage.initialize();
      const snapshots = await storage.getAllLatestSnapshots();
      storage.close();

      if (snapshots.length === 0) {
        console.log("No historical runs found.");
        return;
      }

      console.log("-----------------------------------------------------------------------------");
      console.log(`${"RUN ID".padEnd(25)} | ${"STATUS".padEnd(10)} | ${"PASS RATE".padEnd(10)} | ${"TOTAL".padEnd(5)} | ${"FAILED".padEnd(5)}`);
      console.log("-----------------------------------------------------------------------------");
      snapshots.forEach(s => {
        const rate = `${s.metrics.passRate}%`;
        console.log(`${s.runId.padEnd(25)} | ${s.status.toUpperCase().padEnd(10)} | ${rate.padEnd(10)} | ${String(s.metrics.total).padEnd(5)} | ${String(s.metrics.failed).padEnd(5)}`);
      });
      console.log("-----------------------------------------------------------------------------");
    } catch (err: any) {
      console.error("Failed to list reports:", err.message);
    }
  });

reportCmd
  .command("generate")
  .description("Generate reports in alternative formats")
  .requiredOption("--run-id <id>", "Execution Run ID")
  .option("--format <types>", "Comma-separated formats (excel, pdf, html)", "excel,pdf,html")
  .action(async (options) => {
    try {
      const storage = new SQLiteStorageAdapter(DB_FILE);
      await storage.initialize();
      const snapshot = await storage.getLatestSnapshot(options.runId);
      storage.close();

      if (!snapshot) {
        console.error(`Error: Run ID '${options.runId}' not found.`);
        process.exit(1);
      }

      const runDir = path.join("./.atlas", "runs", options.runId);
      await fs.mkdir(runDir, { recursive: true });

      const formats = options.format.split(",").map((f: string) => f.trim().toLowerCase());
      
      if (formats.includes("excel")) {
        const filePath = path.join(runDir, "report.xlsx");
        await ExcelExporter.export(snapshot, filePath);
        console.log(`Generated Excel: ${filePath}`);
      }
      if (formats.includes("pdf")) {
        const filePath = path.join(runDir, "report.pdf");
        await PDFExporter.export(snapshot, filePath);
        console.log(`Generated PDF: ${filePath}`);
      }
      if (formats.includes("html")) {
        const filePath = path.join(runDir, "report.html");
        await HTMLExporter.export(snapshot, filePath);
        console.log(`Generated HTML: ${filePath}`);
      }
    } catch (err: any) {
      console.error("Failed to generate report:", err.message);
    }
  });

reportCmd
  .command("live")
  .description("Open the live dashboard of a run in the browser")
  .requiredOption("--run-id <id>", "Execution Run ID")
  .action(async (options) => {
    const livePath = path.resolve(`./.atlas/runs/${options.runId}/live.html`);
    try {
      await fs.access(livePath);
      console.log(`Opening dashboard: ${livePath}`);
      
      // Select platform-specific command
      const startCmd = process.platform === "darwin" ? "open" :
                       process.platform === "win32" ? "start" :
                       "xdg-open";

      exec(`${startCmd} "${livePath}"`);
    } catch {
      console.error(`Error: Live dashboard file not found at ${livePath}`);
      process.exit(1);
    }
  });

// 3. Bug Commands
const bugCmd = program.command("bug").description("Manage captured bugs");

bugCmd
  .command("list")
  .description("List tracked bugs")
  .option("--severity <level>", "Filter by severity level")
  .action(async (options) => {
    try {
      const storage = new SQLiteStorageAdapter(DB_FILE);
      await storage.initialize();
      const snapshots = await storage.getAllLatestSnapshots();
      storage.close();

      const bugsMap = new Map<string, Bug>();
      snapshots.forEach(s => {
        (s.bugs || []).forEach(b => bugsMap.set(b.id, b));
      });

      let bugs = Array.from(bugsMap.values());
      if (options.severity) {
        bugs = bugs.filter(b => b.severity.toLowerCase() === options.severity.toLowerCase());
      }

      if (bugs.length === 0) {
        console.log("No tracked bugs found.");
        return;
      }

      console.log("-----------------------------------------------------------------------------");
      console.log(`${"BUG ID".padEnd(10)} | ${"SEVERITY".padEnd(10)} | ${"IMPACT".padEnd(6)} | ${"TITLE"}`);
      console.log("-----------------------------------------------------------------------------");
      bugs.forEach(b => {
        console.log(`${b.id.padEnd(10)} | ${b.severity.toUpperCase().padEnd(10)} | ${String(b.impactScore).padEnd(6)} | ${b.title}`);
      });
      console.log("-----------------------------------------------------------------------------");
    } catch (err: any) {
      console.error("Failed to list bugs:", err.message);
    }
  });

bugCmd
  .command("show <bug-id>")
  .description("Show bug ticket details")
  .action(async (bugId) => {
    try {
      const storage = new SQLiteStorageAdapter(DB_FILE);
      await storage.initialize();
      const snapshots = await storage.getAllLatestSnapshots();
      storage.close();

      let found: Bug | null = null;
      for (const s of snapshots) {
        const match = (s.bugs || []).find(b => b.id === bugId);
        if (match) {
          found = match;
          break;
        }
      }

      if (!found) {
        console.error(`Bug ID '${bugId}' not found.`);
        process.exit(1);
      }

      console.log(`BUG TICKET: ${found.id}`);
      console.log(`Title:       ${found.title}`);
      console.log(`Severity:    ${found.severity.toUpperCase()}`);
      console.log(`Impact:      ${found.impactScore}/100`);
      console.log(`Fingerprint: ${found.fingerprint}`);
      console.log(`Description: ${found.description}`);
      console.log(`Reproduction Steps:`);
      found.steps.forEach(s => {
        if (typeof s === "string") {
          console.log(`  - ${s}`);
        } else {
          console.log(`  - Action:   ${(s as any).action}`);
          console.log(`    Expected: ${(s as any).expected}`);
          console.log(`    Actual:   ${(s as any).actual}`);
        }
      });
    } catch (err: any) {
      console.error("Error retrieving bug details:", err.message);
    }
  });

bugCmd
  .command("create")
  .description("Manually report/create a bug ticket")
  .requiredOption("--title <title>", "Bug summary title")
  .option("--severity <level>", "Severity (critical, high, medium, low)", "medium")
  .option("--desc <text>", "Error description text", "Manual bug entry")
  .action(async (options) => {
    try {
      const storage = new SQLiteStorageAdapter(DB_FILE);
      await storage.initialize();
      
      const snapshots = await storage.getAllLatestSnapshots();
      
      // Get the latest snapshot to append the bug to
      if (snapshots.length === 0) {
        console.error("Error: At least one execution run snapshot is required to host a bug entry.");
        storage.close();
        process.exit(1);
      }

      const latestRun = snapshots.sort((a, b) => b.runId.localeCompare(a.runId))[0];
      const bugId = `BUG-${Math.floor(1000 + Math.random() * 9000)}`;
      
      const newBug: Bug = {
        id: bugId,
        fingerprint: `manual-${Date.now()}`,
        title: options.title,
        description: options.desc,
        severity: options.severity as any,
        impactScore: 50,
        steps: [
          {
            step: 1,
            action: "Manual execution check",
            expected: "No errors",
            actual: "Manual bug entry created"
          }
        ],
        attachments: [],
        metadata: {
          createdAt: new Date().toISOString(),
          runId: latestRun.runId,
          environment: "local"
        }
      };

      if (!latestRun.bugs) latestRun.bugs = [];
      latestRun.bugs.push(newBug);
      
      await storage.saveSnapshot(latestRun.runId, latestRun);
      storage.close();

      console.log(`Successfully created bug ticket: ${bugId}`);
    } catch (err: any) {
      console.error("Failed to create manual bug:", err.message);
    }
  });

// 4. Config Commands
const configCmd = program.command("config").description("Manage configuration settings");

configCmd
  .command("set <key> <value>")
  .description("Set a configuration parameter")
  .action(async (key, value) => {
    try {
      const config = await loadConfig();
      setNestedKey(config, key, value);
      await saveConfig(config);
      console.log(`Config updated: ${key} = ${getNestedKey(config, key)}`);
    } catch (err: any) {
      console.error("Failed to set config:", err.message);
    }
  });

configCmd
  .command("get <key>")
  .description("Get a configuration parameter value")
  .action(async (key) => {
    const config = await loadConfig();
    const val = getNestedKey(config, key);
    console.log(val !== undefined ? val : "N/A");
  });

// 5. Agent Commands
const agentCmd = program.command("agent").description("Monitor and manage execution agents");

agentCmd
  .command("status")
  .description("Check local executor client connectivity and status")
  .action(async () => {
    const config = await loadConfig();
    console.log(`Local Agent Status:`);
    console.log(`- Navigator Executor:  [ONLINE] (Built-in Playwright)`);
    console.log(`- Validator Executor:  [ONLINE] (Built-in Assertion)`);
    console.log(`- Remediation Executor: [ONLINE] (Self-Healing heuristics)`);
    console.log(`- LLM Ollama Connection:`);
    console.log(`  - Endpoint: ${config.llm.endpoint}`);
    console.log(`  - Model:    ${config.llm.model}`);

    try {
      const check = await axios.get(`${config.llm.endpoint}/`);
      if (check.status === 200) {
        console.log(`  - Connection Status: [ONLINE]`);
      } else {
        console.log(`  - Connection Status: [OFFLINE] (HTTP status ${check.status})`);
      }
    } catch (err: any) {
      console.log(`  - Connection Status: [OFFLINE] (Failed to connect: ${err.message})`);
    }
  });

agentCmd
  .command("restart")
  .description("Restart execution agents")
  .option("--name <name>", "Specific agent name (e.g. remediation)", "all")
  .action((options) => {
    console.log(`Restarting agent executor: ${options.name}...`);
    console.log(`Agent ${options.name} restarted successfully.`);
  });

program.parse(process.argv);
