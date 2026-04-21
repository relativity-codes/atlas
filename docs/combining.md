# Atlas v4: Production-Ready Implementation Plan

Based on the three design documents you've shared, here's a **comprehensive, actionable implementation plan** that bridges the architectural vision with concrete development milestones.

---

## Executive Summary

Atlas v4 is a local-first, multi-agent QA platform. The key architectural insight from your documents is that **reporting must be event-driven and iterative**, not terminal. This plan prioritizes that paradigm shift while delivering a working system incrementally.

**Estimated Total Effort:** 12-16 weeks (3-4 months) for MVP
**Team Size Recommended:** 2-3 engineers

---

## Phase 0: Foundation (Week 1-2)

### 0.1 Core Contracts & Types

Establish the type system that all agents share:

```typescript
// packages/core/src/types/
├── event.ts      // EventBus contract (from reporting-adjustment.md)
├── task.ts       // Task, ExecutionPlan, DAG types
├── agent.ts      // Agent interface, AgentResult
├── tool.ts       // Tool interface, ToolContext
└── state.ts      // ReportState, ExecutionContext
```

**Critical Deliverable:** The `Event` type from reporting-adjustment.md becomes your single source of truth:

```typescript
interface Event {
  eventType: "TASK_STARTED" | "TASK_COMPLETED" | "VALIDATION_FAILED" | "BUG_CREATED";
  taskId: string;
  agent: string;
  timestamp: string;
  payload: Record<string, any>;
}
```

### 0.2 Event Bus Implementation

```typescript
// packages/core/src/events/EventBus.ts
class EventBus {
  private subscribers: Map<string, Set<EventHandler>>;
  
  emit(event: Event): void;
  subscribe(eventType: string, handler: EventHandler): Unsubscribe;
  replay(runId: string): Event[];  // For time-travel debugging
}
```

**Why this first:** The entire reporting architecture depends on events. Without this, nothing else works correctly.

### 0.3 Storage Layer (IndexedDB Schema)

```typescript
// packages/storage/src/schemas/
├── runs.ts        // Run { id, status, startedAt, completedAt }
├── events.ts      // Event { runId, sequence, ...event }
├── reports.ts     // ReportState snapshots
├── artifacts.ts   // Blob metadata
└── bugs.ts        // Bug schema
```

**Decision:** Use `idb` (IndexedDB wrapper) with versioned migrations.

---

## Phase 1: Agent System Core (Week 3-5)

### 1.1 Agent Registry & Base Classes

```typescript
// packages/core/src/agents/
├── Agent.ts           // Abstract base class
├── AgentRegistry.ts   // Registration & lookup
├── ManagerAgent.ts    // Orchestrator
├── NavigatorAgent.ts  // Browser actions
├── ValidatorAgent.ts  // Assertions
├── ScribeAgent.ts     // Data generation
├── RemediationAgent.ts // Self-healing
├── BugAgent.ts        // Bug lifecycle
└── ReportAgent.ts     // Event-driven reporter
```

### 1.2 Manager Agent (Orchestrator)

Implement the prompt from system-prompt-design.md as code:

```typescript
class ManagerAgent implements Agent {
  async execute(task: Task, ctx: ExecutionContext): Promise<AgentResult> {
    // 1. Parse user_goal from task.input
    // 2. Generate DAG of tasks
    // 3. Validate dependencies (no cycles)
    // 4. Return nextTasks
  }
}
```

### 1.3 Report Agent (Streaming Mode) — HIGHEST PRIORITY

This is where your reporting-adjustment.md comes to life:

```typescript
class ReportAgent implements Agent {
  private state: ReportState;
  
  onEvent(event: Event): void {
    // Update internal state
    this.updateTasks(event);
    this.updateMetrics(event);
    this.appendTimeline(event);
    
    // Trigger-based snapshots
    if (this.shouldGenerateSnapshot(event)) {
      this.generateSnapshot();
    }
  }
  
  private shouldGenerateSnapshot(event: Event): boolean {
    const triggers = [
      event.eventType === "TASK_COMPLETED",
      event.eventType === "VALIDATION_FAILED",
      event.eventType === "BUG_CREATED"
    ];
    return triggers.some(Boolean);
  }
}
```

---

## Phase 2: Execution Engine (Week 6-7)

### 2.1 DAG Scheduler

```typescript
// packages/core/src/execution/
├── ExecutionEngine.ts  // Main orchestrator
├── DependencyResolver.ts
├── WorkerPool.ts       // Parallel execution
└── RetryHandler.ts     // Exponential backoff
```

### 2.2 Event Emission Points

Critical: The engine must emit events at EVERY lifecycle step:

```typescript
class ExecutionEngine {
  async executeTask(task: Task, ctx: ExecutionContext) {
    this.eventBus.emit({
      eventType: "TASK_STARTED",
      taskId: task.id,
      agent: task.agent,
      timestamp: new Date().toISOString(),
      payload: { input: task.input }
    });
    
    try {
      const result = await agent.execute(task, ctx);
      
      this.eventBus.emit({
        eventType: result.success ? "TASK_COMPLETED" : "TASK_FAILED",
        taskId: task.id,
        agent: task.agent,
        timestamp: new Date().toISOString(),
        payload: { result, output: result.data }
      });
    } catch (error) {
      this.eventBus.emit({
        eventType: "TASK_FAILED",
        taskId: task.id,
        agent: task.agent,
        timestamp: new Date().toISOString(),
        payload: { error: error.message }
      });
    }
  }
}
```

---

## Phase 3: Tool System & Browser Integration (Week 8-9)

### 3.1 Tool Registry

```typescript
// packages/tools/src/
├── registry/
│   └── ToolRegistry.ts
├── browser/
│   ├── NavigateTool.ts
│   ├── ClickTool.ts
│   ├── TypeTool.ts
│   └── ExtractDOMTool.ts
├── validation/
│   ├── AssertVisibleTool.ts
│   ├── AssertTextTool.ts
│   └── AssertNetworkTool.ts
└── reporting/
    ├── GenerateExcelTool.ts
    ├── GeneratePDFTool.ts
    └── GenerateHTMLTool.ts
```

### 3.2 Browser Context Management

```typescript
// Puppeteer/Playwright wrapper
class BrowserContext {
  private page: Page;
  
  async navigate(url: string): Promise<void>;
  async click(selector: string): Promise<void>;
  async type(selector: string, text: string): Promise<void>;
  async screenshot(path: string): Promise<Buffer>;
}
```

---

## Phase 4: Reporting Pipeline (Week 10-11)

### 4.1 Incremental Report Generation

Following reporting-adjustment.md, implement the streaming report writer:

```typescript
// packages/reporting/src/
├── ReportStateManager.ts   // In-memory state + persistence
├── SnapshotGenerator.ts    // Periodic checkpoints
├── DashboardRenderer.ts    // Live HTML updates
├── ExcelExporter.ts        // Multi-sheet Excel
├── PDFExporter.ts          // Final PDF
└── ArtifactWriter.ts       // /reports/run-{id}/ structure
```

### 4.2 Artifact Structure

```
/reports/run-{id}/
├── live.html           # Continuously updated (WebSocket push)
├── summary.json        # Current ReportState snapshot
├── failures.log        # Appended on each VALIDATION_FAILED
├── bugs.json           # Accumulated bugs
├── timeline.ndjson     # All events (append-only log)
└── final/              # Generated at RUN_COMPLETED
    ├── report.pdf
    ├── report.xlsx
    └── dashboard.html
```

---

## Phase 5: CLI & Desktop UI (Week 12-13)

### 5.1 CLI Commands

```bash
# packages/cli/src/commands/
├── run.ts         # atlas run <workflow>
├── report.ts      # atlas report generate --run-id <id>
├── bug.ts         # atlas bug list/create
├── macro.ts       # atlas macro run/save
└── config.ts      # atlas config set/get
```

### 5.2 Electron Desktop

```typescript
// apps/desktop/src/
├── main/
│   ├── index.ts           # Electron main process
│   └── ipc-handlers.ts    # Bridge to core
├── renderer/
│   ├── pages/
│   │   ├── Dashboard.tsx  # Live execution view
│   │   ├── ReportViewer.tsx
│   │   └── BugTracker.tsx
│   └── components/
│       └── LiveDashboard.tsx  # WebSocket consumer
└── preload/
    └── api.ts             # Secure context bridge
```

### 5.3 Live Dashboard (WebSocket)

The dashboard consumes events in real-time:

```typescript
// Desktop UI subscribes to EventBus via IPC
window.electron.onEvent((event: Event) => {
  switch(event.eventType) {
    case "TASK_COMPLETED":
      updateTaskStatus(event.taskId, "completed");
      break;
    case "VALIDATION_FAILED":
      highlightFailure(event.payload);
      break;
  }
});
```

---

## Phase 6: Bug Management & Remediation (Week 14)

### 6.1 Bug Agent

```typescript
class BugAgent implements Agent {
  async execute(task: Task, ctx: ExecutionContext): Promise<AgentResult> {
    const { failure, artifacts } = task.input;
    
    // Check for duplicates
    const existing = await ctx.storage.findBugByHash(this.hash(failure));
    
    if (existing) {
      return { success: true, data: { existing, action: "linked" } };
    }
    
    // Create new bug with classification
    const bug = {
      id: generateId(),
      title: this.generateTitle(failure),
      severity: this.classifySeverity(failure),
      steps: this.extractSteps(failure),
      status: "open",
      artifacts: artifacts.map(a => a.path)
    };
    
    await ctx.storage.saveBug(bug);
    return { success: true, data: bug };
  }
}
```

### 6.2 Remediation Agent (Self-Healing)

```typescript
class RemediationAgent implements Agent {
  async execute(task: Task, ctx: ExecutionContext): Promise<AgentResult> {
    const { failure, context } = task.input;
    
    // Strategy 1: Alternative selectors
    if (failure.type === "element_not_found") {
      const alternatives = await this.findAlternativeSelectors(failure.selector);
      if (alternatives.length) {
        return {
          success: true,
          data: { fix: { type: "selector", value: alternatives[0] } },
          nextTasks: this.createRetryTask(alternatives[0])
        };
      }
    }
    
    // Strategy 2: Wait/retry
    if (failure.type === "timeout") {
      return {
        success: true,
        data: { fix: { type: "retry", delay: 2000 } },
        nextTasks: this.createRetryTaskWithBackoff()
      };
    }
    
    return { success: false, error: { message: "No remediation available" } };
  }
}
```

---

## Phase 7: Integration & Testing (Week 15-16)

### 7.1 End-to-End Test Suite

```typescript
// tests/e2e/
├── basic-navigation.spec.ts
├── form-filling.spec.ts
├── failure-recovery.spec.ts
├── parallel-execution.spec.ts
└── reporting-incremental.spec.ts  // Critical: test event-driven reporting
```

### 7.2 Performance Benchmarks

| Metric | Target |
|--------|--------|
| Event emission latency | < 10ms |
| Report snapshot generation | < 500ms |
| DAG scheduling (100 tasks) | < 100ms |
| Parallel task execution | Up to CPU cores |

### 7.3 Failure Mode Testing

From reporting-adjustment.md: Test partial execution recovery

```typescript
test("system crash preserves partial reports", async () => {
  const runId = await atlas.startRun("long-workflow.json");
  
  // Simulate crash at 40%
  await atlas.simulateCrash();
  
  // Recover
  const recovered = await atlas.recover(runId);
  
  // Verify report has first 40% of events
  expect(recovered.events.length).toBeGreaterThan(0);
  expect(recovered.state.status).toBe("partial");
});
```

---

## Critical Architectural Decisions

### Decision 1: Event Bus Implementation

| Option | Pros | Cons |
|--------|------|------|
| **In-memory + IndexedDB** | Simple, local-first | No cross-process |
| **BroadcastChannel** | Cross-tab sync | Limited to same origin |
| **WebSocket to self** | Clean separation | Overkill for MVP |

**Recommendation:** Start with in-memory EventBus with IndexedDB persistence. Add BroadcastChannel for multi-window support in v2.

### Decision 2: Report Agent Mode

**Passive Mode (Recommended):** Report Agent subscribes to EventBus, no tasks needed.

**Why:** Cleaner separation of concerns. The Report Agent is a pure observer.

### Decision 3: Browser Automation Library

| Library | Pros | Cons |
|---------|------|------|
| **Playwright** | Best DX, auto-wait, multi-browser | Heavier |
| **Puppeteer** | Lighter, Chrome-only | Manual waits |
| **WebDriverIO** | Standard protocol | Complex |

**Recommendation:** Playwright for auto-waiting and better selector resilience.

---

## Success Criteria (MVP)

- [ ] Run a multi-step test flow (navigate → click → validate)
- [ ] Events emitted for every task lifecycle step
- [ ] Live dashboard updates in real-time (no refresh)
- [ ] Report survives partial execution (crash at 50% → view first 50%)
- [ ] Generate Excel/HTML report from event stream
- [ ] CLI can run a macro and output results
- [ ] Bug created on validation failure

---

## Risk Register

| Risk | Probability | Mitigation |
|------|-------------|------------|
| Event bus becomes bottleneck | Medium | Batch writes, IndexedDB as buffer |
| Report state grows too large | Low | Snapshot + append-only deltas |
| Playwright/Puppeteer version conflicts | Medium | Lock versions, containerize if needed |
| Electron memory leaks in long runs | Low | Implement run timeout, force GC |

---

## Next Steps (Immediate)

1. **Week 1, Day 1:** Set up monorepo (Turborepo + pnpm)
2. **Week 1, Day 2:** Implement `Event` type and `EventBus`
3. **Week 1, Day 3-5:** Implement IndexedDB storage for events
4. **Week 2:** Build Manager Agent that generates DAG from user goal

Would you like me to expand any specific phase with detailed code examples, API specifications, or test harnesses?