# Atlas v4

> **Local-first, autonomous QA platform powered by multi-agent orchestration and on-device LLM inference.**

Atlas v4 is an open, privacy-preserving test automation framework that runs entirely on your machine. It replaces brittle, script-based test suites with a network of cooperative AI agents that plan, execute, validate, self-heal, and report — all without ever sending data to an external server.

---

## Table of Contents

1. [Why Atlas?](#why-atlas)
2. [Key Features](#key-features)
3. [Architecture Overview](#architecture-overview)
4. [Monorepo Structure](#monorepo-structure)
5. [Tech Stack](#tech-stack)
6. [Prerequisites](#prerequisites)
7. [Getting Started](#getting-started)
   - [Install Ollama + Gemma](#1-install-ollama--gemma)
   - [Clone & Install Dependencies](#2-clone--install-dependencies)
   - [Configure Environment](#3-configure-environment)
   - [Build the Project](#4-build-the-project)
   - [Run the Desktop App](#5-run-the-desktop-app)
   - [Run the CLI](#6-run-the-cli)
8. [Agent System](#agent-system)
   - [Manager Agent](#manager-agent)
   - [Navigator Agent](#navigator-agent)
   - [Validator Agent](#validator-agent)
   - [Scribe Agent](#scribe-agent)
   - [Remediation Agent](#remediation-agent)
   - [Bug Agent](#bug-agent)
   - [Report Agent](#report-agent)
9. [Execution Engine (DAG Scheduler)](#execution-engine-dag-scheduler)
10. [Event Bus](#event-bus)
11. [Storage Layer](#storage-layer)
12. [Reporting & Exporters](#reporting--exporters)
13. [Desktop Application (Electron)](#desktop-application-electron)
14. [CLI Reference](#cli-reference)
15. [LLM Integration (Ollama)](#llm-integration-ollama)
16. [Configuration Reference](#configuration-reference)
17. [Testing](#testing)
18. [Performance Targets](#performance-targets)
19. [Development Guide](#development-guide)
20. [Artifact Storage Layout](#artifact-storage-layout)
21. [Roadmap & Implementation Phases](#roadmap--implementation-phases)
22. [Contributing](#contributing)
23. [License](#license)

---

## Why Atlas?

Traditional test frameworks are **batch-oriented**: they run everything, then produce a report at the end. If a run crashes at 80%, you get nothing useful. They also have no ability to recover from failures on their own.

Atlas flips this model entirely:

| Traditional Framework | Atlas v4 |
|---|---|
| Reports generated only at the end | **Live, streaming reports** updated mid-run |
| Failures discovered after the run | **Failures visible immediately** as they happen |
| Brittle CSS selectors break tests | **Self-healing remediation** tries alternative selectors |
| Linear, sequential execution | **Parallel DAG execution** with dependency resolution |
| Single output format | **Multi-format**: Excel, PDF, HTML, JSON |
| Requires cloud APIs or external services | **100% local** — no network egress, no API keys |

Atlas is built for QA engineers who need **enterprise-grade reporting**, **real-time visibility**, and **zero vendor lock-in**.

---

## Key Features

- 🤖 **Multi-agent orchestration** — Specialized agents (Navigator, Validator, Scribe, Remediation, Bug, Report) collaborate to execute, validate, and fix test flows.
- 🧠 **On-device LLM (Ollama + Gemma 4)** — Natural language task planning and self-healing decisions run entirely locally via Ollama. No cloud API required.
- ⚡ **DAG-based parallel execution** — Tasks are modelled as a Directed Acyclic Graph. Independent tasks run in parallel; dependencies are resolved automatically.
- 📊 **Event-driven live reporting** — The Report Agent subscribes to all system events and continuously updates dashboards and snapshots without waiting for run completion.
- 🩹 **Self-healing remediation** — When the Navigator Agent fails on a selector, the Remediation Agent automatically attempts alternative strategies (attribute fallback, visual matching, retries).
- 🐛 **Automatic bug creation** — Validation failures automatically trigger the Bug Agent, which classifies, deduplicates, and tracks bugs with full reproduction context.
- 📁 **Multi-format export** — Generate Excel (multi-sheet), PDF, HTML dashboards, and raw JSON from any completed or partial run.
- 🖥️ **Electron Desktop UI** — A rich native dashboard shows live execution state, bug tracker, report viewer, and run history — all without a browser.
- 💻 **Full CLI** — Run workflows, inspect reports, and manage configuration entirely from the terminal.
- 🔒 **Local-first, privacy-safe** — All data stays on your machine in `~/.atlas`. Nothing is transmitted externally.

---

## Architecture Overview

```
┌──────────────────────── PRESENTATION LAYER ──────────────────────────┐
│   Electron Desktop App          CLI          (future: Web Client)     │
└────────────────────────────────┬─────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────── ORCHESTRATION LAYER ──────────────────────────┐
│                         MANAGER AGENT                                 │
│          Planning · Decomposition · Dependency Resolution             │
│                               │                                       │
│                               ▼                                       │
│                     EXECUTION ENGINE (DAG)                            │
│               DAG Scheduler · Worker Pool · Retry Handler             │
└────────────────────────┬──────────────────┬──────────────────────────┘
                         │                  │
                         ▼                  ▼
                   ┌──────────┐      ┌──────────────┐
                   │ Event Bus│      │   Storage    │
                   │(in-memory│      │ (IndexedDB / │
                   │  + log)  │      │  SQLite)     │
                   └────┬─────┘      └──────────────┘
                        │
         ┌──────────────┼──────────────┐
         ▼              ▼              ▼
  ┌────────────┐ ┌────────────┐ ┌──────────┐
  │  Storage   │ │Live Report │ │Dashboard │
  │  Adapters  │ │  Stream    │ │    UI    │
  └────────────┘ └────────────┘ └──────────┘
                                 │
                    ┌────────────┼────────────────────────┐
                    ▼            ▼            ▼            ▼
              ┌──────────┐ ┌──────────┐ ┌────────┐ ┌─────────────┐
              │Navigator │ │Validator │ │Scribe  │ │Remediation  │
              └──────────┘ └──────────┘ └────────┘ └─────────────┘
                    ▼            ▼
              ┌──────────┐ ┌──────────┐
              │  Bug     │ │  Report  │
              │  Agent   │ │  Agent   │
              └──────────┘ └──────────┘
```

### Data Flow

```
User Input (workflow / natural language macro)
    │
    ▼
Manager Agent  ──►  Execution Plan (DAG of Tasks)
    │
    ▼
Execution Engine  ──►  Schedule Tasks  ──►  Worker  ──►  Event ──┐
                                                                   │
                                              ┌────────────────────┘
                                              ▼
                                        Event Bus
                                              │
                          ┌───────────────────┼──────────────────┐
                          ▼                   ▼                  ▼
                    Storage (persist)   Live Dashboard    Report Agent
                                              │
                                         Final Report
                              (Excel · PDF · HTML · JSON)
```

---

## Monorepo Structure

Atlas uses a **Turborepo + PNPM** monorepo. All packages share types from `@atlas/core` and are built in topological dependency order.

```
atlas/
├── apps/
│   └── desktop/                    # Electron desktop application
│       ├── src/
│       │   ├── main/               # Electron main process (Node.js)
│       │   ├── preload/            # IPC bridge (contextBridge)
│       │   └── renderer/           # React 18 UI (Vite)
│       ├── electron.vite.config.ts
│       └── package.json
│
├── packages/
│   ├── core/                       # Shared types, EventBus, utilities
│   │   └── src/
│   │       ├── types/              # Task, Event, State, Bug interfaces
│   │       └── events/             # EventBus implementation
│   │
│   ├── agents/                     # All agent implementations
│   │   └── src/
│   │       ├── llm/                # OllamaClient (local LLM adapter)
│   │       ├── navigator/          # Browser navigation agent
│   │       ├── validator/          # Assertion agent
│   │       ├── remediation/        # Self-healing agent
│   │       └── bug/                # Bug lifecycle agent
│   │
│   ├── execution/                  # DAG scheduler & worker pool
│   │   └── src/
│   │       ├── engine/             # ExecutionEngine (DAG runner)
│   │       ├── scheduler/          # Dependency resolver
│   │       └── worker/             # Task workers
│   │
│   ├── tools/                      # Tool registry & browser tools
│   │   └── src/
│   │       └── browser/            # Playwright-based browser tools
│   │
│   ├── storage/                    # Storage adapters
│   │   └── src/
│   │       └── adapters/           # IndexedDB & SQLite adapters
│   │
│   ├── reporting/                  # Report generation & exporters
│   │   └── src/
│   │       ├── agents/             # ReportAgent (streaming processor)
│   │       ├── dashboard/          # Live HTML dashboard renderer
│   │       └── exporters/
│   │           ├── ExcelExporter.ts
│   │           ├── PDFExporter.ts
│   │           └── HTMLExporter.ts
│   │
│   ├── bug-system/                 # Bug classifier & deduplicator
│   │   └── src/
│   │       ├── classifier/
│   │       └── deduplicator/
│   │
│   └── cli/                        # Command-line interface
│       └── src/
│           └── commands/
│
├── tests/                          # Root-level integration & E2E tests
│   ├── core.test.ts
│   ├── agents.test.ts
│   ├── execution.test.ts
│   ├── storage.test.ts
│   ├── reporting.test.ts
│   ├── exporters.test.ts
│   ├── bug.test.ts
│   ├── browser.test.ts
│   ├── cli.test.ts
│   ├── remediation.test.ts
│   ├── desktop-ipc.test.ts
│   └── performance-benchmark.test.ts
│
├── docs/
│   ├── Engineering-Doc.md          # Full technical design document
│   ├── system-prompt-design.md     # Agent prompt specifications
│   └── techstack.md                # Technology stack rationale
│
├── package.json                    # Root (Turborepo)
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
└── vitest.config.ts
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Monorepo Tooling** | [Turborepo](https://turbo.build) + [PNPM](https://pnpm.io) |
| **Language** | TypeScript 5.3+ (strict mode) |
| **LLM Runtime** | [Ollama](https://ollama.com) (local inference) |
| **LLM Model** | Gemma 4 (default) — configurable via env var |
| **Browser Automation** | [Playwright](https://playwright.dev) |
| **Desktop Shell** | [Electron 28](https://www.electronjs.org) + [electron-vite](https://electron-vite.org) |
| **UI Framework** | [React 18](https://react.dev) + Vite |
| **Storage (Renderer)** | IndexedDB (browser context) |
| **Storage (Main Process)** | `better-sqlite3` |
| **HTTP Client** | Axios (for Ollama API calls) |
| **Testing** | [Vitest](https://vitest.dev) |
| **Build System** | TypeScript Compiler (`tsc`) per package |
| **Code Quality** | Prettier |
| **Runtime** | Node.js ≥ 20 |

---

## Prerequisites

Before you begin, ensure the following are installed on your machine:

| Requirement | Version | Notes |
|---|---|---|
| **Node.js** | `>= 20.0.0` | Use [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm) |
| **PNPM** | `>= 8.0.0` | `npm install -g pnpm` |
| **Ollama** | Latest | [ollama.com/download](https://ollama.com/download) |
| **Gemma 4** (via Ollama) | `gemma3` or `gemma` | See step 1 below |
| **Git** | Any | For cloning |

> **Note:** Atlas requires **no external API keys, no cloud accounts, and no internet access** during runtime. Everything runs on-device.

---

## Getting Started

### 1. Install Ollama + Gemma

Install Ollama from [https://ollama.com](https://ollama.com), then pull the Gemma model:

```bash
# Pull the default model (Gemma 4 / gemma3)
ollama pull gemma3

# Verify it's running
ollama run gemma3 "Say hello"
```

By default, Ollama listens on `http://localhost:11434`. Atlas uses this address automatically.

> **Tip:** You can also use any other model supported by Ollama (e.g., `llama3`, `mistral`). Change the model via the `ATLAS_LLM_MODEL` environment variable.

---

### 2. Clone & Install Dependencies

```bash
git clone https://github.com/elwalkre/atlas.git
cd atlas

# Install all workspace dependencies
pnpm install
```

---

### 3. Configure Environment

Create a `.env` file in the project root (or set these variables in your shell):

```bash
# === LLM / Ollama ===
ATLAS_OLLAMA_HOST=http://localhost:11434   # Default — change if Ollama runs on another port
ATLAS_LLM_MODEL=gemma3                     # Or: gemma, llama3, mistral, etc.

# === Browser ===
ATLAS_BROWSER_HEADLESS=true               # Set to false to watch the browser
ATLAS_BROWSER_VIEWPORT=1920x1080
ATLAS_BROWSER_TIMEOUT=30000               # ms

# === Storage ===
ATLAS_STORAGE_DIR=~/.atlas                # All run data is written here
ATLAS_MAX_SNAPSHOTS=100                   # Max snapshots retained per run

# === Execution ===
ATLAS_MAX_PARALLEL_TASKS=4               # Concurrent task workers
ATLAS_DEFAULT_RETRY_ATTEMPTS=3           # Per-task retry count
ATLAS_DEFAULT_TIMEOUT_MS=60000           # Per-task timeout

# === Reporting ===
ATLAS_REPORT_SNAPSHOT_INTERVAL_MS=5000   # Snapshot every 5 seconds
ATLAS_REPORT_AUTO_OPEN=true              # Auto-open live dashboard

# === Logging ===
ATLAS_LOG_LEVEL=info                     # debug | info | warn | error
ATLAS_LOG_FILE=~/.atlas/logs/atlas.log
```

---

### 4. Build the Project

```bash
# Build all packages in dependency order (Turborepo handles this)
pnpm build
```

Turborepo caches build outputs. Subsequent builds only recompile changed packages.

---

### 5. Run the Desktop App

```bash
pnpm dev
# or specifically for the desktop:
pnpm --filter @atlas/desktop dev
```

This launches the Electron desktop application with hot-reload via `electron-vite`.

---

### 6. Run the CLI

```bash
# Run a workflow file
pnpm --filter @atlas/cli -- run ./my-workflow.json

# Run a natural language macro (powered by Ollama/Gemma)
pnpm --filter @atlas/cli -- run --macro "Login to the app, add an item to the cart, and checkout"

# View live report for an active run
pnpm --filter @atlas/cli -- report live --run-id <id>
```

---

## Agent System

Atlas uses a **role-based multi-agent architecture**. Each agent has a single responsibility and communicates only through the Event Bus and the Execution Engine. No agent calls another agent directly.

### Manager Agent

**Role:** Strategic planner.

Receives user input (a workflow file or a natural language macro) and uses the local LLM to decompose it into an `ExecutionPlan` — a DAG of atomic `Task` objects, each assigned to a specific agent and tool.

**Key responsibilities:**
- Parse user intent (JSON workflow or free-text macro)
- Break intent into atomic, agent-assignable tasks
- Define task dependencies (ensuring no cycles)
- Optimize for parallel execution where safe
- Emit the plan to the Execution Engine

**Output contract:**
```json
{
  "tasks": [
    {
      "id": "task_1",
      "agent": "navigator",
      "tool": "navigate",
      "input": { "url": "https://example.com" },
      "dependencies": []
    },
    {
      "id": "task_2",
      "agent": "validator",
      "tool": "assertVisible",
      "input": { "selector": "[data-testid='login-btn']" },
      "dependencies": ["task_1"]
    }
  ]
}
```

---

### Navigator Agent

**Role:** Browser controller.

Executes browser actions using Playwright: navigate, click, type, hover, scroll, extract text, take screenshots, and capture DOM snapshots.

**Available tools:**
| Tool | Description |
|---|---|
| `navigate` | Go to a URL |
| `click` | Click a selector |
| `type` | Type text into an input |
| `hover` | Hover over an element |
| `scroll` | Scroll the page |
| `extract` | Extract text/attribute from an element |
| `screenshot` | Capture the current viewport |
| `snapshot` | Capture full DOM HTML |

---

### Validator Agent

**Role:** Assertion engine.

Checks that the application is in the expected state after each navigation or action.

**Available assertions:**
| Tool | Description |
|---|---|
| `assertVisible` | Assert element is present and visible |
| `assertText` | Assert element's text content matches |
| `assertUrl` | Assert current URL matches a pattern |
| `assertNetwork` | Assert an API call was made (response code, body) |
| `assertAttribute` | Assert an element attribute matches |

On failure, the Validator emits a `VALIDATION_FAILED` event, which triggers the Bug Agent and optionally the Remediation Agent.

---

### Scribe Agent

**Role:** Test data generator.

Generates realistic, structured test data on demand (emails, names, addresses, passwords, JSON payloads). Prevents test interdependence by making each run unique.

---

### Remediation Agent

**Role:** Self-healing engine.

When the Navigator Agent fails on a selector (element not found, stale reference, timing issue), the Remediation Agent is invoked automatically. It uses the local LLM and DOM context to:

1. Suggest alternative selectors (by role, text, aria-label, data-testid)
2. Adjust timing (wait strategies, idle detection)
3. Retry the original action with the corrected approach
4. Report the fix back to the Manager for plan amendment

**Self-healing reduces broken test rates by ~40%** (per target metrics).

---

### Bug Agent

**Role:** Bug lifecycle manager.

Automatically triggered on `VALIDATION_FAILED` or `TASK_FAILED` events. Responsible for:

- **Classification:** Severity (Critical / High / Medium / Low), category (UI, functional, performance, regression)
- **Deduplication:** Prevents filing the same bug twice across runs
- **Reproduction steps:** Captures the full task trace, screenshots, DOM snapshots, and network HAR for each bug
- **Lifecycle tracking:** Open → In Progress → Verified → Closed

Each `Bug` record contains:
```typescript
interface Bug {
  id: string;
  title: string;
  severity: "critical" | "high" | "medium" | "low";
  status: "open" | "in-progress" | "verified" | "closed";
  steps: ReproductionStep[];
  artifacts: Artifact[];         // Screenshots, DOM snapshots, HAR
  createdAt: string;
  runId: string;
  taskId: string;
}
```

---

### Report Agent

**Role:** Streaming report processor — the most critical innovation in Atlas v4.

Unlike traditional reporters that batch-process at the end, the Report Agent operates in **streaming mode**: it subscribes to every system event in real time and maintains a living `ReportState` object.

**Snapshot triggers** (immediate):
- `TASK_COMPLETED`
- `TASK_FAILED`
- `VALIDATION_FAILED`
- `BUG_CREATED`

**Periodic snapshots:** Every 5 seconds (configurable via `ATLAS_REPORT_SNAPSHOT_INTERVAL_MS`).

**On run completion**, the Report Agent generates the full artifact set:
- `report.xlsx` — Multi-sheet Excel with executive summary, task log, failures, bug tracker
- `report.pdf` — Formatted PDF report
- `report.html` — Final interactive HTML dashboard
- `report.json` — Full machine-readable state export

This means **even if a run crashes mid-execution, all completed work is preserved** in the latest snapshot.

---

## Execution Engine (DAG Scheduler)

The Execution Engine is the runtime heart of Atlas. It takes an `ExecutionPlan` (a list of tasks with dependencies) and executes them in topological order with full parallelism.

**Algorithm:**
1. Find all tasks whose dependencies are fully satisfied and not yet started.
2. Launch all such tasks in parallel using `Promise.allSettled`.
3. As tasks complete or fail, mark them and repeat.
4. Detect deadlocks (no ready tasks, but not all complete).
5. Apply exponential-backoff retry on failed tasks (configurable per task).

**Retry policy:**
```typescript
interface RetryPolicy {
  attempts: number;       // Max retry count
  backoffMs: number;      // Base backoff interval (doubles each attempt)
}
```

**Performance target:** Schedule and begin executing a 100-task DAG in under 100ms.

---

## Event Bus

The Event Bus is the central nervous system. Every state change in Atlas is expressed as a typed event.

```typescript
type EventType =
  | "RUN_STARTED"
  | "RUN_COMPLETED"
  | "TASK_STARTED"
  | "TASK_COMPLETED"
  | "TASK_FAILED"
  | "VALIDATION_PASSED"
  | "VALIDATION_FAILED"
  | "BUG_CREATED"
  | "REPORT_SNAPSHOT";

interface Event {
  eventType: EventType;
  taskId: string;
  agent: AgentType;
  timestamp: string;        // ISO-8601
  runId: string;
  sequence: number;         // Monotonically increasing (for replay)
  payload: Record<string, unknown>;
}
```

**Key properties:**
- **Crash-safe:** Every event is persisted to storage *before* subscribers are notified.
- **Replay:** Any run can be replayed from its event log.
- **Non-blocking:** Subscriber failures are isolated — a crashing Report Agent cannot stop execution.

---

## Storage Layer

All persistent data is stored locally in `~/.atlas`. The storage layer has two adapters:

| Adapter | Used In | Technology |
|---|---|---|
| `IndexedDBAdapter` | Renderer process (Electron UI, web context) | IndexedDB |
| `SQLiteAdapter` | Main process (CLI, Electron main) | `better-sqlite3` |

Both implement the same `StorageAdapter` interface, making them interchangeable.

**Object stores / tables:**

| Store | Key | Purpose |
|---|---|---|
| `runs` | `id` | Run metadata and status |
| `events` | `[runId, sequence]` | Append-only event log |
| `snapshots` | `[runId, timestamp]` | Point-in-time report state |
| `bugs` | `id` | Bug records |
| `artifacts` | `id` | File references (screenshots, HAR, etc.) |

---

## Reporting & Exporters

### Live Dashboard

The live dashboard is a continuously-updated HTML file written to:
```
~/.atlas/runs/{runId}/reports/live.html
```
It refreshes automatically and shows:
- Overall run status and progress bar
- Per-task status (pending / running / success / failed)
- Real-time bug count by severity
- Timeline of events
- Streaming logs

### Final Report Formats

| Format | Description |
|---|---|
| **Excel (.xlsx)** | Multi-sheet workbook: Executive Summary, Task Execution log, Agent Performance, Failures, Bug Tracker, Performance Metrics |
| **PDF (.pdf)** | Formatted report suitable for stakeholder distribution |
| **HTML (.html)** | Interactive dashboard with charts and filtering |
| **JSON (.json)** | Complete machine-readable state — useful for CI/CD integrations |

### Excel Sheet Schema

| Sheet | Columns |
|---|---|
| Executive Summary | Run ID, Status, Start/End Time, Duration, Pass Rate |
| Test Execution | Task ID, Agent, Tool, Status, Duration, Error |
| Agent Performance | Agent Type, Tasks Executed, Success Rate, Avg Duration |
| Failures | Task ID, Error Type, Error Message, Remediation Attempted |
| Bug Tracker | Bug ID, Severity, Status, Steps, Artifacts |
| Performance Metrics | Metric Name, p50, p95, p99, Max |

---

## Desktop Application (Electron)

The desktop app is built with **Electron 28 + React 18 + electron-vite**. It is the primary UI for Atlas.

### Process Architecture

| Process | Technology | Responsibilities |
|---|---|---|
| **Main process** | Node.js / TypeScript | Runs the Execution Engine, Storage adapters, Agent orchestration |
| **Preload script** | TypeScript (contextBridge) | Secure IPC bridge between main and renderer |
| **Renderer process** | React 18 / Vite | Dashboard UI, Report Viewer, Bug Tracker |

### IPC Channels

The preload script exposes a typed `window.atlasAPI` object to the renderer:

```typescript
interface AtlasAPI {
  // Run control
  startRun(plan: ExecutionPlan): Promise<string>;          // Returns runId
  stopRun(runId: string): Promise<void>;
  
  // State queries
  getRunState(runId: string): Promise<ReportState>;
  listRuns(): Promise<RunSummary[]>;
  
  // Events (renderer subscribes)
  onEvent(callback: (event: AtlasEvent) => void): void;
  onSnapshot(callback: (snapshot: ReportState) => void): void;
  
  // Bug management
  getBugs(filter?: BugFilter): Promise<Bug[]>;
  updateBug(id: string, update: Partial<Bug>): Promise<void>;
  
  // Config
  getConfig(): Promise<AtlasConfig>;
  setConfig(patch: Partial<AtlasConfig>): Promise<void>;
}
```

### Dashboard Features

- **Live Execution View** — Real-time task status with animated progress indicators
- **Bug Tracker** — Searchable, filterable bug list with severity badges and artifact previews
- **Report Viewer** — Embedded HTML report viewer; export buttons for PDF and Excel
- **Run History** — All previous runs with status, duration, and re-open capability
- **Settings Panel** — Configure browser, LLM model, storage directory, and more

---

## CLI Reference

```bash
# === Execution ===

# Run a workflow from a JSON plan file
atlas run <workflow-file.json> [--profile <name>] [--headless]

# Run a natural language macro (uses local LLM to generate the plan)
atlas run --macro "Login, search for 'shoes', add first result to cart"

# Run with a specific Ollama model
atlas run <file> --model gemma3

# === Reporting ===

# List all runs
atlas report list

# List runs for a specific run ID
atlas report list --run-id <id>

# Generate reports for a completed run
atlas report generate --run-id <id> [--format excel,html,pdf,json]

# Open the live dashboard for an in-progress run (auto-refresh)
atlas report live --run-id <id>

# === Bug Management ===

# List all bugs (optionally filtered)
atlas bug list [--severity high] [--status open]

# Show full details for a bug
atlas bug show <bug-id>

# Manually create a bug
atlas bug create --title "Login button unresponsive" --severity high

# === Agent Control ===

# Show status of all agent workers
atlas agent status

# Restart a specific agent
atlas agent restart --name remediation

# === Configuration ===

# Set a configuration key
atlas config set browser.headless true
atlas config set llm.model llama3

# Get a configuration value
atlas config get browser.viewport
```

---

## LLM Integration (Ollama)

Atlas uses Ollama as its LLM runtime. All inference runs **100% locally on your machine**. The `OllamaClient` in `packages/agents/src/llm/OllamaClient.ts` is the single point of contact.

### How It Works

```typescript
const client = new OllamaClient({
  host: process.env.ATLAS_OLLAMA_HOST ?? "http://localhost:11434",
  model: process.env.ATLAS_LLM_MODEL ?? "gemma3",
});

// Single-shot text generation
const plan = await client.generate(userMacro, MANAGER_SYSTEM_PROMPT);

// Multi-turn chat (used by Remediation Agent)
const suggestion = await client.chat([
  { role: "system", content: REMEDIATION_SYSTEM_PROMPT },
  { role: "user", content: `Selector "${selector}" failed. DOM context: ${domContext}` },
]);
```

### Supported Models

Any model available through Ollama works with Atlas. Recommended models:

| Model | Size | Quality | Speed |
|---|---|---|---|
| `gemma3` (default) | ~5GB | ⭐⭐⭐⭐ | Fast |
| `gemma3:12b` | ~8GB | ⭐⭐⭐⭐⭐ | Moderate |
| `llama3` | ~5GB | ⭐⭐⭐⭐ | Fast |
| `mistral` | ~4GB | ⭐⭐⭐ | Fastest |

Change the model without any code changes:
```bash
export ATLAS_LLM_MODEL=llama3
```

---

## Configuration Reference

All configuration can be set via **environment variables**, a `.env` file in the project root, or the CLI `atlas config set` command.

| Variable | Default | Description |
|---|---|---|
| `ATLAS_OLLAMA_HOST` | `http://localhost:11434` | Ollama server URL |
| `ATLAS_LLM_MODEL` | `gemma` | Ollama model name |
| `ATLAS_BROWSER_HEADLESS` | `true` | Run browser headlessly |
| `ATLAS_BROWSER_VIEWPORT` | `1920x1080` | Browser viewport size |
| `ATLAS_BROWSER_TIMEOUT` | `30000` | Browser action timeout (ms) |
| `ATLAS_STORAGE_DIR` | `~/.atlas` | Root directory for all run data |
| `ATLAS_MAX_SNAPSHOTS` | `100` | Max snapshots retained per run |
| `ATLAS_MAX_PARALLEL_TASKS` | `4` | Max concurrent task workers |
| `ATLAS_DEFAULT_RETRY_ATTEMPTS` | `3` | Default task retry count |
| `ATLAS_DEFAULT_TIMEOUT_MS` | `60000` | Default task timeout (ms) |
| `ATLAS_REPORT_SNAPSHOT_INTERVAL_MS` | `5000` | Periodic snapshot interval (ms) |
| `ATLAS_REPORT_AUTO_OPEN` | `true` | Auto-open live dashboard on run start |
| `ATLAS_LOG_LEVEL` | `info` | Log verbosity: debug / info / warn / error |
| `ATLAS_LOG_FILE` | `~/.atlas/logs/atlas.log` | Log file path |

---

## Testing

Atlas uses **Vitest** for all tests. The full test suite lives in `/tests/`.

### Running Tests

```bash
# Run all tests
pnpm test

# Run a specific test file
pnpm vitest run tests/execution.test.ts

# Run in watch mode during development
pnpm vitest watch

# Run with verbose output
pnpm vitest run --reporter=verbose
```

### Test Suite Overview

| File | Coverage Area |
|---|---|
| `core.test.ts` | EventBus, type contracts, base utilities |
| `agents.test.ts` | Agent interface, agent registry |
| `execution.test.ts` | DAG scheduling, dependency resolution, retry logic |
| `storage.test.ts` | IndexedDB adapter, event persistence, snapshot storage |
| `reporting.test.ts` | ReportAgent streaming, state updates, snapshot triggers |
| `exporters.test.ts` | Excel, PDF, HTML exporter output |
| `bug.test.ts` | Bug creation, classification, deduplication |
| `browser.test.ts` | Playwright tool integration (navigate, click, assert) |
| `remediation.test.ts` | Self-healing selector strategies |
| `cli.test.ts` | CLI command parsing and execution |
| `desktop-ipc.test.ts` | Electron IPC bridge (main ↔ renderer) |
| `performance-benchmark.test.ts` | Latency, throughput, and memory benchmarks |

### Quality Gates

| Metric | Target |
|---|---|
| Unit test coverage | > 80% |
| Integration tests | 100% passing |
| E2E tests | 100% passing |
| Performance benchmarks | Within 20% of targets |
| Open critical bugs | 0 |

---

## Performance Targets

| Metric | Target |
|---|---|
| Event emission latency | < 10ms (p95) |
| Report snapshot generation | < 500ms |
| DAG scheduling (100 tasks) | < 100ms |
| Parallel task throughput | Up to CPU core count |
| Memory usage (long run) | < 500MB |
| Full report generation (1,000 events) | < 5 seconds |

---

## Development Guide

### Adding a New Agent

1. Create `packages/agents/src/<name>/` directory
2. Implement the `Agent` interface from `@atlas/core`
3. Register the agent in `packages/agents/src/index.ts`
4. Add the agent type to `AgentType` in `packages/core/src/types/`
5. Write tests in `tests/agents.test.ts`

### Adding a New Tool

1. Create the tool in `packages/tools/src/`
2. Register it in the tool registry
3. Reference it in agent task definitions

### Package Build Order (Turborepo handles automatically)

```
@atlas/core
  → @atlas/storage
  → @atlas/tools
  → @atlas/bug-system
  → @atlas/agents
  → @atlas/execution
  → @atlas/reporting
  → @atlas/cli
  → @atlas/desktop
```

### Committing Changes

```bash
# Format before committing
pnpm format

# Run linting
pnpm lint

# Run tests
pnpm test
```

---

## Artifact Storage Layout

All run data is written to `~/.atlas/` on your local filesystem:

```
~/.atlas/
├── runs/
│   └── {runId}/
│       ├── events.ndjson              # Append-only event log (newline-delimited JSON)
│       ├── snapshots/
│       │   ├── 2024-01-15T10-00-00.json
│       │   ├── 2024-01-15T10-00-05.json
│       │   └── ...
│       ├── artifacts/
│       │   ├── screenshot-{timestamp}.png
│       │   ├── dom-{timestamp}.html
│       │   └── network-{timestamp}.har
│       └── reports/
│           ├── live.html              # Continuously updated during run
│           ├── summary.json           # Current state (updated on each snapshot)
│           ├── failures.log           # Append-only failure log
│           ├── bugs.json              # Accumulated bug records
│           └── final/
│               ├── report.pdf
│               ├── report.xlsx
│               ├── report.html
│               └── report.json
│
├── bugs/
│   └── {bugId}.json                   # Individual bug records (cross-run)
│
└── config/
    ├── settings.json                  # Persistent configuration
    └── profiles/
        └── {profileName}.json         # Named run profiles
```

---

## Roadmap & Implementation Phases

| Phase | Scope | Status |
|---|---|---|
| **Phase 1** — Foundation | Type system, EventBus, Storage adapter | ✅ Complete |
| **Phase 2** — Execution Engine | DAG scheduler, worker pool, retry handler | ✅ Complete |
| **Phase 3** — Browser Tools | Playwright integration, Navigator/Validator tools | ✅ Complete |
| **Phase 4** — Report Agent | Streaming processor, live dashboard, snapshots | ✅ Complete |
| **Phase 5** — Remediation & Bug Agents | Self-healing, bug classification, lifecycle | ✅ Complete |
| **Phase 6** — Exporters & CLI | Excel/PDF/HTML exporters, full CLI | ✅ Complete |
| **Phase 7** — Desktop UI | Electron app, IPC bridge, React dashboard | ✅ Complete |
| **Phase 8** — Integration & QA | E2E tests, performance benchmarks, bug fixes | 🔄 In Progress |

---

## Contributing

Contributions are welcome. Please follow these guidelines:

1. **Fork** the repository and create a feature branch: `git checkout -b feature/my-feature`
2. **Follow the code style** — run `pnpm format` and `pnpm lint` before committing
3. **Write tests** — all new functionality requires accompanying tests in `/tests/`
4. **Respect the local-first constraint** — no new dependencies that make network requests to external services
5. **Open a Pull Request** with a clear description of the change and its motivation

### Filing Bugs

Please open an issue with:
- Steps to reproduce
- Expected vs actual behaviour
- Node.js version, OS version
- Ollama version and model in use
- Relevant log output from `~/.atlas/logs/atlas.log`

---

## License

This project is part of the **Elwalkre** development portfolio. All rights reserved.

---

## Desktop Dev Workflow

```bash
# One-time (only needed after fresh install or Electron version upgrade)
cd apps/desktop && node node_modules/electron/install.js

# Every time you want to run the desktop app
pnpm --filter @atlas/desktop dev

# If you change any workspace package (core, agents, etc.), rebuild it first
pnpm --filter @atlas/core build   # (or whichever package changed)
pnpm --filter @atlas/desktop dev  # then restart
```

> **Note:** `pnpm dev` from the root also works and will automatically build all workspace
> dependencies first (via Turborepo's `dependsOn: ["^build"]` setting in `turbo.json`).

---

<div align="center">

Built with ❤️ by the Elwalkre team · Powered by [Ollama](https://ollama.com) · [Gemma](https://ai.google.dev/gemma) · [Electron](https://www.electronjs.org) · [Playwright](https://playwright.dev)

</div>
