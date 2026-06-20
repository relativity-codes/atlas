import { app, BrowserWindow, ipcMain, shell } from "electron";
import * as path from "node:path";
import * as fs from "node:fs";
import { EventBus, ExecutionPlan, Task, Bug, ReportState, Event } from "@atlas/core";
import { ExecutionEngine, ExecutionContext } from "@atlas/execution";
import { SQLiteStorageAdapter } from "@atlas/storage";
import { ExcelExporter, PDFExporter, HTMLExporter, ReportAgent } from "@atlas/reporting";
import { NavigatorAgent, ValidatorAgent, RemediationAgent, BugAgent } from "@atlas/agents";
import { BrowserContextManager } from "@atlas/tools";

function getProjectRoot() {
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, "turbo.json"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const ROOT_DIR = getProjectRoot();
const CONFIG_FILE = path.join(ROOT_DIR, ".atlas", "config.json");
const DB_FILE = path.join(ROOT_DIR, ".atlas", "storage.db");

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
    const data = await fs.promises.readFile(CONFIG_FILE, "utf-8");
    return { ...defaults, ...JSON.parse(data) };
  } catch {
    return defaults;
  }
}

// Save configuration
async function saveConfig(config: any) {
  await fs.promises.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
  await fs.promises.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
}

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 650,
    titleBarStyle: "hiddenInset", // native look on macOS
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // IPC Setup
  
  // Check Ollama health status
  ipcMain.handle("check-ollama", async (_, endpoint) => {
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(2000) });
      return res.status === 200 || res.ok;
    } catch {
      return false;
    }
  });

  // 1. Get Config
  ipcMain.handle("get-config", async () => {
    return await loadConfig();
  });

  // 2. Set Config
  ipcMain.handle("set-config", async (_, config) => {
    await saveConfig(config);
    return config;
  });

  // 3. Get Runs
  ipcMain.handle("get-runs", async () => {
    const storage = new SQLiteStorageAdapter(DB_FILE);
    await storage.initialize();
    const snapshots = await storage.getAllLatestSnapshots();
    storage.close();
    // Sort runs descending by creation timestamp
    return snapshots.sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bTime - aTime;
    });
  });

  // 4. Get Bugs
  ipcMain.handle("get-bugs", async () => {
    const storage = new SQLiteStorageAdapter(DB_FILE);
    await storage.initialize();
    const snapshots = await storage.getAllLatestSnapshots();
    storage.close();

    const bugsMap = new Map<string, Bug>();
    snapshots.forEach((s) => {
      (s.bugs || []).forEach((b) => bugsMap.set(b.id, b));
    });
    return Array.from(bugsMap.values());
  });

  // 5. Generate Report
  ipcMain.handle("generate-report", async (_, runId, format) => {
    const storage = new SQLiteStorageAdapter(DB_FILE);
    await storage.initialize();
    const snapshot = await storage.getLatestSnapshot(runId);
    storage.close();

    if (!snapshot) {
      throw new Error(`Run ID '${runId}' not found.`);
    }

    const runDir = path.join(ROOT_DIR, ".atlas", "runs", runId);
    await fs.promises.mkdir(runDir, { recursive: true });

    if (format === "excel") {
      const filePath = path.join(runDir, "report.xlsx");
      await ExcelExporter.export(snapshot, filePath);
      return filePath;
    } else if (format === "pdf") {
      const filePath = path.join(runDir, "report.pdf");
      await PDFExporter.export(snapshot, filePath);
      return filePath;
    } else if (format === "html") {
      const filePath = path.join(runDir, "report.html");
      await HTMLExporter.export(snapshot, filePath);
      return filePath;
    }
    throw new Error(`Unsupported report format: ${format}`);
  });

  // 6. Open Run Folder
  ipcMain.handle("open-run-folder", async (_, runId) => {
    const runDir = path.join(ROOT_DIR, ".atlas", "runs", runId);
    if (fs.existsSync(runDir)) {
      await shell.openPath(runDir);
      return true;
    }
    return false;
  });

  // 7. Run Workflow
  ipcMain.handle("run-workflow", async (ipcEvent, plan: ExecutionPlan, options: { headless?: boolean; profile?: string } = {}) => {
    const config = await loadConfig();
    const runId = `run-${Date.now()}`;
    
    const headless = options.headless !== undefined ? options.headless : config.browser.headless;
    process.env.ATLAS_HEADLESS = String(headless);
    process.env.ATLAS_OLLAMA_HOST = config.llm.endpoint;
    process.env.ATLAS_LLM_MODEL = config.llm.model;

    // Send RUN_STARTED event manually
    ipcEvent.sender.send("run-event", {
      eventType: "RUN_STARTED",
      runId,
      timestamp: new Date().toISOString(),
      payload: { plan }
    });

    await fs.promises.mkdir(path.dirname(DB_FILE), { recursive: true });
    const storage = new SQLiteStorageAdapter(DB_FILE);
    await storage.initialize();

    const eventBus = new EventBus();

    // Event topics to handle
    const eventTypes = [
      "RUN_STARTED", "RUN_COMPLETED", "TASK_STARTED", "TASK_COMPLETED", "TASK_FAILED",
      "VALIDATION_PASSED", "VALIDATION_FAILED", "BUG_CREATED", "REPORT_SNAPSHOT",
      "PLAN_CREATED", "PLAN_UPDATED", "REMEDIATION_PROPOSED", "REMEDIATION_EXECUTED"
    ];

    for (const type of eventTypes) {
      eventBus.subscribe(type as any, async (e) => {
        await storage.appendEvent(e);
        // Forward event updates to renderer
        ipcEvent.sender.send("run-event", e);
      });
    }

    // Setup reporting agent
    const reportAgent = new ReportAgent(eventBus, path.join(ROOT_DIR, ".atlas"));

    const syncSnapshot = async () => {
      const state = reportAgent.getState();
      if (state) {
        await storage.saveSnapshot(runId, state);
      }
    };

    eventBus.subscribe("TASK_COMPLETED", syncSnapshot);
    eventBus.subscribe("TASK_FAILED", syncSnapshot);
    eventBus.subscribe("BUG_CREATED", syncSnapshot);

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

    try {
      const result = await engine.execute(plan, ctx);
      await syncSnapshot();

      // Query historical bugs for deduplication
      const pastSnapshots = await storage.getAllLatestSnapshots();
      const existingBugs: Bug[] = [];
      for (const snap of pastSnapshots) {
        if (snap.bugs) {
          existingBugs.push(...snap.bugs);
        }
      }

      const failedTasks = Object.entries(result.taskResults).filter(([_, res]) => !res.success);
      if (failedTasks.length > 0) {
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
              await eventBus.emit({
                eventType: "BUG_CREATED",
                runId,
                taskId,
                agent: "bug",
                timestamp: new Date().toISOString(),
                payload: { bug }
              });
              existingBugs.push(bug);
            }
          } catch (err) {
            console.error("Bug analysis failure:", err);
          }
        }
      }

      const finalState = reportAgent.getState();
      if (finalState) {
        finalState.status = result.success ? "completed" : "failed";
        finalState.completedAt = new Date().toISOString();
        await storage.saveSnapshot(runId, finalState);

        const runDir = path.join(ROOT_DIR, ".atlas", "runs", runId);
        await fs.promises.mkdir(runDir, { recursive: true });

        const xlsxPath = path.join(runDir, "report.xlsx");
        const pdfPath = path.join(runDir, "report.pdf");
        const htmlPath = path.join(runDir, "report.html");

        await ExcelExporter.export(finalState, xlsxPath);
        await PDFExporter.export(finalState, pdfPath);
        await HTMLExporter.export(finalState, htmlPath);

        ipcEvent.sender.send("run-event", {
          eventType: "RUN_COMPLETED",
          runId,
          timestamp: new Date().toISOString(),
          payload: { status: finalState.status, snapshot: finalState }
        });
      }
    } catch (err: any) {
      console.error("Workflow engine execution error:", err);
      ipcEvent.sender.send("run-event", {
        eventType: "RUN_COMPLETED",
        runId,
        timestamp: new Date().toISOString(),
        payload: { status: "failed", error: err.message }
      });
    } finally {
      try {
        await BrowserContextManager.getInstance().close();
      } catch (err) {
        console.error("Failed closing browser context:", err);
      }
      storage.close();
    }

    return runId;
  });

  // 8. Generate Plan from Natural Language (does NOT execute — user reviews first)
  ipcMain.handle("generate-plan", async (_, url: string, scenario: string) => {
    const config = await loadConfig();
    process.env.ATLAS_OLLAMA_HOST = config.llm.endpoint;
    process.env.ATLAS_LLM_MODEL  = config.llm.model;

    const MANAGER_SYSTEM_PROMPT = `You are an expert QA automation planner for the Atlas v4 framework.
Your ONLY job is to output a single valid JSON object — no markdown, no explanation, no code fences.

Atlas ExecutionPlan schema:
{
  "id": "<string>",
  "tasks": [
    {
      "id": "<string>",
      "agent": "navigator" | "validator",
      "tool": "navigate" | "click" | "type" | "hover" | "extract" | "screenshot" | "assert",
      "input": { <tool params> },
      "dependencies": ["<task-id>"]
    }
  ]
}

Tool input shapes:
- navigate:   { url: string }
- click:      { selector: string, timeoutMs?: number }
- type:       { selector: string, text: string }
- hover:      { selector: string }
- extract:    { selector: string, attribute?: string }
- screenshot: {}
- assert:     { assertion: "visible"|"text"|"url", expected: { selector?: string, value: string, matchType?: "exact"|"contains" } }

Rules:
1. First task must always be navigator.navigate to the provided URL.
2. Every navigate must be followed by at least one validator.assert.
3. Use dependencies to enforce ordering.
4. Keep task ids short and descriptive.
5. Prefer data-testid, aria-label, role selectors over CSS.
6. Output ONLY the raw JSON object. No markdown. No explanation.`;

    const userPrompt = `URL: ${url}\nTest scenario: ${scenario}`;

    const { OllamaClient } = await import("@atlas/agents/llm");
    const llm = new OllamaClient({ host: config.llm.endpoint, model: config.llm.model });
    const raw = await llm.generate(userPrompt, MANAGER_SYSTEM_PROMPT);

    // Strip any accidental markdown fences
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const plan = JSON.parse(cleaned);

    if (!plan.tasks || !Array.isArray(plan.tasks)) {
      throw new Error("LLM returned an invalid plan: missing tasks array.");
    }
    if (!plan.id) plan.id = `nl-plan-${Date.now()}`;

    return plan;
  });


  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
