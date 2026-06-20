import React, { useState, useEffect, useRef } from "react";

// TypeScript declarations for Electron IPC Bridge
declare global {
  interface Window {
    electron: {
      runWorkflow: (plan: any, options?: any) => Promise<string>;
      onEvent: (callback: (event: any) => void) => () => void;
      getRuns: () => Promise<any[]>;
      getBugs: () => Promise<any[]>;
      generateReport: (runId: string, format: string) => Promise<string>;
      generatePlan: (url: string, scenario: string) => Promise<any>;
      openRunFolder: (runId: string) => Promise<boolean>;
      checkOllama: (endpoint: string) => Promise<boolean>;
      getConfig: () => Promise<any>;
      setConfig: (config: any) => Promise<any>;
    };
  }
}

// AI prompt template users can copy into ChatGPT / Claude / Gemini
const ATLAS_AI_PROMPT = `You are a QA automation expert. Generate a valid Atlas v4 workflow plan JSON for the following website or app.

Atlas workflow JSON schema:
{
  "id": "string (unique plan identifier)",
  "tasks": [
    {
      "id": "string (unique task id)",
      "agent": "navigator" | "validator" | "scribe",
      "tool": "navigate" | "click" | "type" | "hover" | "extract" | "screenshot" | "assert",
      "input": { /* tool-specific parameters */ },
      "dependencies": ["task-id"] // optional: list of task ids this depends on
    }
  ]
}

Agent & tool reference:
- navigator.navigate    → { url: string }
- navigator.click       → { selector: string, timeoutMs?: number }
- navigator.type        → { selector: string, text: string }
- navigator.hover       → { selector: string }
- navigator.extract     → { selector: string, attribute?: string }
- navigator.screenshot  → {}
- validator.assert      → { assertion: "visible"|"text"|"url", expected: { selector?: string, value: string, matchType?: "exact"|"contains" } }
- scribe (test data)    → { type: "email"|"name"|"password"|"address" }

Rules:
- Every navigate task should be followed by at least one validator.assert task
- Use dependency arrays to model sequential steps
- Tasks without dependencies run in parallel
- Keep task ids short and descriptive (e.g. "nav-login", "assert-dashboard")
- Selectors should prefer data-testid, aria-label, role, then CSS class

My website/app URL: [YOUR URL HERE]
Describe what you want to test: [DESCRIBE YOUR TEST SCENARIO]

Generate ONLY the raw JSON, no explanation or markdown fences.`;

// Preset workflows available to trigger out-of-the-box
const PRESET_PLANS = [
  {
    name: "Example.com Standard Flow (Pass)",
    description: "Navigates to example.com and validates the heading text 'Example Domain'. Expected to succeed.",
    plan: {
      id: "preset-pass",
      tasks: [
        {
          id: "step-1-nav",
          agent: "navigator",
          tool: "navigate",
          input: { url: "https://example.com" }
        },
        {
          id: "step-2-validate",
          agent: "validator",
          tool: "assert",
          input: {
            assertion: "text",
            expected: { selector: "h1", value: "Example Domain", matchType: "exact" }
          },
          dependencies: ["step-1-nav"]
        }
      ]
    }
  },
  {
    name: "Broken Selector & Bug Logging (Fail)",
    description: "Navigates to example.com, then attempts to click a non-existent button. Expected to fail and trigger BugAgent analysis.",
    plan: {
      id: "preset-fail",
      tasks: [
        {
          id: "step-1-nav",
          agent: "navigator",
          tool: "navigate",
          input: { url: "https://example.com" }
        },
        {
          id: "step-2-broken-click",
          agent: "navigator",
          tool: "click",
          input: { selector: "#wrong-submit-id", timeoutMs: 1500 },
          dependencies: ["step-1-nav"]
        }
      ]
    }
  }
];

export default function App() {
  const [activeTab, setActiveTab] = useState<"task-board" | "runs-catalog" | "bug-tracker" | "config">("task-board");
  
  // App Config Settings
  const [config, setConfig] = useState({
    browser: { headless: true, viewport: "1280x720" },
    llm: { endpoint: "http://localhost:11434", model: "gemma" }
  });
  
  // Ollama Connectivity Status
  const [ollamaConnected, setOllamaConnected] = useState<boolean>(false);
  
  // Storage catalogs
  const [runs, setRuns] = useState<any[]>([]);
  const [bugs, setBugs] = useState<any[]>([]);
  
  // Active Execution States
  const [activePlanIdx, setActivePlanIdx] = useState<number>(0);
  const [customPlanJson, setCustomPlanJson] = useState<string>("");
  const [planMode, setPlanMode] = useState<"preset" | "prompt" | "custom">("prompt");
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [showPrompt, setShowPrompt] = useState<boolean>(true);
  const [promptUrl, setPromptUrl] = useState<string>("https://example.com");
  const [promptScenario, setPromptScenario] = useState<string>("Login flow with email/password");
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  
  const [activeRun, setActiveRun] = useState<{
    runId: string;
    status: "idle" | "running" | "completed" | "failed";
    tasks: any[];
    logs: string[];
    progress: number;
    metrics: { total: number; success: number; failed: number; bugs: number };
  }>({
    runId: "",
    status: "idle",
    tasks: [],
    logs: [],
    progress: 0,
    metrics: { total: 0, success: 0, failed: 0, bugs: 0 }
  });

  const logsEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll logs terminal
  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeRun.logs]);

  // Initial Data Load
  useEffect(() => {
    loadAppConfig();
    refreshData();

    // Guard: preload may not have injected window.electron yet
    if (!window.electron) {
      console.error("[Atlas] window.electron is undefined — preload script did not load. Check preload path in main/index.ts.");
      return;
    }

    // Subscribe to IPC event updates
    const unsubscribe = window.electron.onEvent((event: any) => {
      handleRuntimeEvent(event);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Periodic health check of Ollama
  useEffect(() => {
    checkOllamaHealth();
    const interval = setInterval(checkOllamaHealth, 10000);
    return () => clearInterval(interval);
  }, [config.llm.endpoint]);

  const loadAppConfig = async () => {
    try {
      const savedConfig = await window.electron.getConfig();
      setConfig(savedConfig);
    } catch (err) {
      console.error("Failed to load configuration:", err);
    }
  };

  const checkOllamaHealth = async () => {
    try {
      const isOk = await window.electron.checkOllama(config.llm.endpoint);
      setOllamaConnected(isOk);
    } catch {
      setOllamaConnected(false);
    }
  };

  const refreshData = async () => {
    try {
      const fetchedRuns = await window.electron.getRuns();
      const fetchedBugs = await window.electron.getBugs();
      setRuns(fetchedRuns);
      setBugs(fetchedBugs);
    } catch (err) {
      console.error("Failed to refresh catalog database data:", err);
    }
  };

  // Safe handler to react to main-process streamed EventBus sequences
  const handleRuntimeEvent = (e: any) => {
    const timestampStr = new Date(e.timestamp).toLocaleTimeString();
    
    setActiveRun((prev) => {
      // Avoid reacting to events from another run session
      if (prev.runId && prev.runId !== e.runId) {
        return prev;
      }

      let nextStatus = prev.status;
      let nextTasks = [...prev.tasks];
      let nextLogs = [...prev.logs];
      let nextMetrics = { ...prev.metrics };
      
      switch (e.eventType) {
        case "RUN_STARTED": {
          nextStatus = "running";
          const tasksFromPlan = e.payload?.plan?.tasks || [];
          nextTasks = tasksFromPlan.map((t: any) => ({
            id: t.id,
            agent: t.agent,
            tool: t.tool,
            input: t.input,
            status: "pending",
            error: null
          }));
          nextLogs = [`[${timestampStr}] 🚀 Run initialized: ${e.runId}`];
          nextMetrics = { total: nextTasks.length, success: 0, failed: 0, bugs: 0 };
          break;
        }

        case "TASK_STARTED": {
          const task = nextTasks.find((t) => t.id === e.taskId);
          if (task) {
            task.status = "running";
          }
          nextLogs.push(`[${timestampStr}] ⚡ [${e.agent}] Task '${e.taskId}' matches to tool '${task?.tool || "unknown"}' and starts executing...`);
          break;
        }

        case "TASK_COMPLETED": {
          const task = nextTasks.find((t) => t.id === e.taskId);
          if (task) {
            task.status = "completed";
          }
          nextMetrics.success += 1;
          nextLogs.push(`[${timestampStr}] ✅ [${e.agent}] Task '${e.taskId}' completed successfully.`);
          break;
        }

        case "TASK_FAILED": {
          const task = nextTasks.find((t) => t.id === e.taskId);
          if (task) {
            task.status = "failed";
            task.error = e.payload?.error || { message: "Task failed" };
          }
          nextMetrics.failed += 1;
          nextLogs.push(`[${timestampStr}] ❌ [${e.agent}] Task '${e.taskId}' failed: ${task?.error?.message}`);
          break;
        }

        case "REMEDIATION_PROPOSED": {
          nextLogs.push(`[${timestampStr}] 🔧 [Remediation] Self-healing proposed: ${e.payload?.proposal?.description || "Adapt selectors"}`);
          break;
        }

        case "REMEDIATION_EXECUTED": {
          nextLogs.push(`[${timestampStr}] 🧪 [Remediation] Executed healing patch: ${e.payload?.action || "unknown"}`);
          break;
        }

        case "BUG_CREATED": {
          nextMetrics.bugs += 1;
          const bug = e.payload?.bug;
          nextLogs.push(`[${timestampStr}] 🐞 [BugAgent] Captured new bug issue: ${bug?.id} - "${bug?.title}" (Severity: ${bug?.severity?.toUpperCase()})`);
          break;
        }

        case "RUN_COMPLETED": {
          nextStatus = e.payload?.status === "completed" ? "completed" : "failed";
          const stateStr = nextStatus.toUpperCase();
          nextLogs.push(`[${timestampStr}] ${nextStatus === "completed" ? "🎉" : "⚠️"} Run completed with status: ${stateStr}`);
          
          // Re-trigger catalog list updates
          setTimeout(() => {
            refreshData();
          }, 500);
          break;
        }

        default:
          break;
      }

      // Calculate progress percentage
      const completedCount = nextMetrics.success + nextMetrics.failed;
      const progress = nextMetrics.total > 0 ? Math.round((completedCount / nextMetrics.total) * 100) : 0;

      return {
        runId: e.runId,
        status: nextStatus,
        tasks: nextTasks,
        logs: nextLogs,
        progress,
        metrics: nextMetrics
      };
    });
  };

  const handleGeneratePlan = async () => {
    if (!promptUrl) return;
    setIsGeneratingPlan(true);
    setGenerationError(null);
    try {
      const plan = await window.electron.generatePlan(promptUrl, promptScenario);
      const jsonString = JSON.stringify(plan, null, 2);
      setCustomPlanJson(jsonString);
    } catch (err: any) {
      console.error("Plan generation failed:", err);
      setGenerationError(err.message || "Failed to generate plan");
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  // Launching the test run
  const handleLaunchRun = async () => {
    let planToRun: any;
    if (planMode === "preset") {
      planToRun = PRESET_PLANS[activePlanIdx].plan;
    } else {
      try {
        planToRun = JSON.parse(customPlanJson);
        if (!planToRun.tasks || !Array.isArray(planToRun.tasks)) {
          throw new Error("Plan JSON must contain a 'tasks' array.");
        }
        if (!planToRun.id) {
          planToRun.id = `plan-${Date.now()}`;
        }
      } catch (err: any) {
        alert(`Invalid Custom JSON: ${err.message}`);
        return;
      }
    }

    // Set active execution variables
    setActiveRun({
      runId: `run-${Date.now()}`,
      status: "idle",
      tasks: [],
      logs: ["Preparing execution engines..."],
      progress: 0,
      metrics: { total: 0, success: 0, failed: 0, bugs: 0 }
    });

    try {
      await window.electron.runWorkflow(planToRun, { headless: config.browser.headless });
    } catch (err: any) {
      console.error("Execution trigger failed:", err);
      alert(`Execution trigger failed: ${err.message}`);
    }
  };

  // Saving Configuration form
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await window.electron.setConfig(config);
      setConfig(updated);
      alert("Settings updated and saved successfully!");
      checkOllamaHealth();
    } catch (err: any) {
      alert(`Failed to save settings: ${err.message}`);
    }
  };

  // Generate and download reports
  const handleGenerateReport = async (runId: string, format: string) => {
    try {
      const savedPath = await window.electron.generateReport(runId, format);
      alert(`Report generated: ${savedPath}`);
    } catch (err: any) {
      alert(`Failed to generate report: ${err.message}`);
    }
  };

  // Open output runs folder
  const handleOpenFolder = async (runId: string) => {
    try {
      const ok = await window.electron.openRunFolder(runId);
      if (!ok) {
        alert("Report output folder not found. Please verify if reports have been generated.");
      }
    } catch (err: any) {
      alert(`Failed to open directory: ${err.message}`);
    }
  };

  return (
    <div className="app-container">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div>
          <div className="sidebar-brand">
            <span className="sidebar-logo">Atlas QA</span>
            <span className="sidebar-version">v4.0</span>
          </div>

          <ul className="nav-list">
            <li className="nav-item">
              <button
                className={`nav-btn ${activeTab === "task-board" ? "active" : ""}`}
                onClick={() => setActiveTab("task-board")}
              >
                <span>📋</span> Task Board
              </button>
            </li>
            <li className="nav-item">
              <button
                className={`nav-btn ${activeTab === "runs-catalog" ? "active" : ""}`}
                onClick={() => setActiveTab("runs-catalog")}
              >
                <span>🗄️</span> Runs Catalog
              </button>
            </li>
            <li className="nav-item">
              <button
                className={`nav-btn ${activeTab === "bug-tracker" ? "active" : ""}`}
                onClick={() => setActiveTab("bug-tracker")}
              >
                <span>🐞</span> Bug Tracker
              </button>
            </li>
            <li className="nav-item">
              <button
                className={`nav-btn ${activeTab === "config" ? "active" : ""}`}
                onClick={() => setActiveTab("config")}
              >
                <span>⚙️</span> Configuration
              </button>
            </li>
          </ul>
        </div>

        <div className="sidebar-footer">
          <div className="ollama-status-card">
            <div className={`status-dot ${ollamaConnected ? "connected" : ""}`}></div>
            <div>
              <div style={{ fontWeight: 600 }}>Ollama Server</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                {ollamaConnected ? "Connected (Local LLM)" : "Offline (Connecting...)"}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Panel Content */}
      <main className="dashboard-main">
        {/* Header Section */}
        <header className="dashboard-header">
          <div className="header-meta">
            <h1 className="header-title">
              {activeTab === "task-board" && "E2E Execution Board"}
              {activeTab === "runs-catalog" && "Historical Runs Database"}
              {activeTab === "bug-tracker" && "Bug Tracking Portal"}
              {activeTab === "config" && "Platform Setup"}
            </h1>
            <p className="header-subtitle">
              {activeTab === "task-board" && "Monitor real-time workflow task sequences and local browser execution logs."}
              {activeTab === "runs-catalog" && "List previously saved local test results and download spreadsheet/PDF exports."}
              {activeTab === "bug-tracker" && "Review unique, severity-categorized bug tickets captured by BugAgent."}
              {activeTab === "config" && "Configure local-first headless states, viewport sizes, and LLM servers."}
            </p>
          </div>

          <div className="header-actions">
            {activeTab === "task-board" && activeRun.status !== "running" && (
              <button 
                className="btn btn-primary" 
                onClick={handleLaunchRun}
                disabled={
                  (planMode === "preset" ? false : !customPlanJson) ||
                  (planMode === "custom" || planMode === "prompt" ? (() => {
                    try { JSON.parse(customPlanJson); return false; } catch { return true; }
                  })() : false)
                }
              >
                ⚡ Launch Workflow Run
              </button>
            )}
            {(activeTab === "runs-catalog" || activeTab === "bug-tracker") && (
              <button className="btn btn-secondary" onClick={refreshData}>
                🔄 Sync Database
              </button>
            )}
          </div>
        </header>

        {/* Viewport content */}
        <div className="view-viewport">
          
          {/* TAB 1: TASK BOARD */}
          {activeTab === "task-board" && (
            <div>
              {/* Configuration triggers when Idle */}
              {activeRun.status === "idle" && (
                <div className="glass-card">
                  <h3 style={{ marginBottom: "1rem" }}>Configure Workspace Workflow</h3>
                  
                  <style>{`
                    @keyframes spin {
                      0% { transform: rotate(0deg); }
                      100% { transform: rotate(360deg); }
                    }
                  `}</style>

                  <div className="form-group" style={{ display: "flex", gap: "1.5rem", marginBottom: "1.5rem" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                      <input 
                        type="radio" 
                        name="planType" 
                        checked={planMode === "prompt"} 
                        onChange={() => setPlanMode("prompt")} 
                      />
                      🤖 AI Plan Generator
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                      <input 
                        type="radio" 
                        name="planType" 
                        checked={planMode === "preset"} 
                        onChange={() => setPlanMode("preset")} 
                      />
                      Select Preset Workflow
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                      <input 
                        type="radio" 
                        name="planType" 
                        checked={planMode === "custom"} 
                        onChange={() => setPlanMode("custom")} 
                      />
                      Define Custom Plan (JSON)
                    </label>
                  </div>

                  {planMode === "preset" && (
                    <div className="form-group">
                      <label className="form-label">Active Presets</label>
                      <select 
                        className="form-control"
                        value={activePlanIdx}
                        onChange={(e) => setActivePlanIdx(Number(e.target.value))}
                      >
                        {PRESET_PLANS.map((preset, idx) => (
                          <option key={idx} value={idx}>{preset.name}</option>
                        ))}
                      </select>
                      <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "0.5rem" }}>
                        {PRESET_PLANS[activePlanIdx].description}
                      </p>
                    </div>
                  )}

                  {planMode === "custom" && (
                    <div className="form-group">
                      {/* AI Prompt Panel */}
                      <div style={{
                        background: "rgba(168, 85, 247, 0.05)",
                        border: "1px solid rgba(168, 85, 247, 0.2)",
                        borderRadius: "var(--radius-md)",
                        marginBottom: "1.25rem",
                        overflow: "hidden"
                      }}>
                        <button
                          type="button"
                          onClick={() => setShowPrompt(p => !p)}
                          style={{
                            width: "100%",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "0.75rem 1rem",
                            background: "transparent",
                            border: "none",
                            color: "#c084fc",
                            fontFamily: "var(--font-family)",
                            fontSize: "0.85rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            textTransform: "uppercase",
                            letterSpacing: "0.05em"
                          }}
                        >
                          <span>🤖 AI Prompt — Generate workflow with ChatGPT / Claude / Gemini</span>
                          <span style={{ fontSize: "0.7rem", opacity: 0.7 }}>{showPrompt ? "▲ collapse" : "▼ expand"}</span>
                        </button>

                        {showPrompt && (
                          <div style={{ padding: "0 1rem 1rem 1rem" }}>
                            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "0.75rem", lineHeight: 1.6 }}>
                              Copy this prompt into any AI assistant, fill in your URL and test scenario, then paste the generated JSON into the editor below.
                            </p>
                            <pre style={{
                              background: "rgba(0,0,0,0.4)",
                              border: "1px solid rgba(255,255,255,0.06)",
                              borderRadius: "var(--radius-sm)",
                              padding: "1rem",
                              fontSize: "0.75rem",
                              fontFamily: "monospace",
                              color: "#a7f3d0",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                              maxHeight: "220px",
                              overflowY: "auto",
                              lineHeight: 1.5,
                              marginBottom: "0.75rem"
                            }}>{ATLAS_AI_PROMPT}</pre>
                            <button
                              type="button"
                              className={`btn ${copiedPrompt ? "btn-success" : "btn-secondary"}`}
                              style={{ fontSize: "0.82rem", padding: "0.5rem 1rem" }}
                              onClick={() => {
                                navigator.clipboard.writeText(ATLAS_AI_PROMPT);
                                setCopiedPrompt(true);
                                setTimeout(() => setCopiedPrompt(false), 2500);
                              }}
                            >
                              {copiedPrompt ? "✅ Copied to clipboard!" : "📋 Copy prompt"}
                            </button>
                          </div>
                        )}
                      </div>

                      <label className="form-label">Paste Generated Workflow JSON Here</label>
                      <textarea
                        className="form-control"
                        rows={10}
                        style={{ fontFamily: "monospace", fontSize: "0.85rem" }}
                        placeholder='{"id": "my-plan", "tasks": [{"id": "step-1", "agent": "navigator", "tool": "navigate", "input": {"url": "https://yoursite.com"}}]}'
                        value={customPlanJson}
                        onChange={(e) => setCustomPlanJson(e.target.value)}
                      />
                      {customPlanJson && (() => {
                        try { JSON.parse(customPlanJson); return <p style={{ fontSize: "0.8rem", color: "var(--accent-green)", marginTop: "0.4rem" }}>✅ Valid JSON</p>; }
                        catch { return <p style={{ fontSize: "0.8rem", color: "var(--accent-rose)", marginTop: "0.4rem" }}>⚠️ Invalid JSON — check syntax before launching</p>; }
                      })()}
                    </div>
                  )}

                  {planMode === "prompt" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                      <div className="form-group">
                        <label className="form-label">Website/App URL</label>
                        <input 
                          type="text" 
                          className="form-control" 
                          placeholder="e.g. https://yoursite.com" 
                          value={promptUrl}
                          onChange={(e) => setPromptUrl(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Describe what you want to test</label>
                        <textarea 
                          className="form-control" 
                          rows={4}
                          placeholder="e.g. Login flow with email/password and assert user dashboard loads" 
                          value={promptScenario}
                          onChange={(e) => setPromptScenario(e.target.value)}
                        />
                      </div>

                      <button 
                        type="button"
                        className="btn btn-secondary" 
                        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}
                        disabled={isGeneratingPlan || !promptUrl}
                        onClick={handleGeneratePlan}
                      >
                        {isGeneratingPlan ? (
                          <>
                            <span style={{ 
                              width: "1rem", 
                              height: "1rem", 
                              border: "2px solid currentColor", 
                              borderRightColor: "transparent", 
                              borderRadius: "50%", 
                              display: "inline-block", 
                              animation: "spin 1s linear infinite" 
                            }}></span>
                            Generating Plan via Local AI...
                          </>
                        ) : (
                          "🤖 Generate Plan"
                        )}
                      </button>

                      {generationError && (
                        <div style={{ color: "var(--accent-rose)", fontSize: "0.85rem", marginTop: "0.5rem", padding: "0.75rem", background: "rgba(244, 63, 94, 0.05)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(244, 63, 94, 0.2)" }}>
                          ⚠️ Generation Error: {generationError}
                        </div>
                      )}

                      {customPlanJson && (
                        <div style={{ marginTop: "0.5rem", borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "1rem" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                            <label className="form-label" style={{ marginBottom: 0 }}>Review & Edit Plan</label>
                            {(() => {
                              try { JSON.parse(customPlanJson); return <span style={{ fontSize: "0.75rem", color: "var(--accent-green)" }}>✅ Valid JSON</span>; }
                              catch { return <span style={{ fontSize: "0.75rem", color: "var(--accent-rose)" }}>⚠️ Invalid JSON</span>; }
                            })()}
                          </div>
                          <textarea
                            className="form-control"
                            rows={8}
                            style={{ fontFamily: "monospace", fontSize: "0.85rem" }}
                            value={customPlanJson}
                            onChange={(e) => setCustomPlanJson(e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <button 
                    className="btn btn-primary" 
                    onClick={handleLaunchRun}
                    disabled={
                      (planMode === "preset" ? false : !customPlanJson) ||
                      (planMode === "custom" || planMode === "prompt" ? (() => {
                        try { JSON.parse(customPlanJson); return false; } catch { return true; }
                      })() : false)
                    }
                  >
                    ⚡ Launch Local Workflow
                  </button>
                </div>
              )}

              {/* Live Status Layout */}
              {activeRun.status !== "idle" && (
                <div className="execution-layout">
                  {/* Left task sequence grid */}
                  <div className="execution-left">
                    <div className="glass-card" style={{ padding: "1.5rem", marginBottom: "1rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                        <div>
                          <div style={{ fontSize: "0.75rem", textTransform: "uppercase", color: "var(--text-muted)" }}>Active run</div>
                          <div style={{ fontSize: "1.1rem", fontWeight: "bold", fontFamily: "monospace" }}>{activeRun.runId}</div>
                        </div>
                        <span className={`badge ${
                          activeRun.status === "running" ? "badge-cyan" :
                          activeRun.status === "completed" ? "badge-success" : "badge-rose"
                        }`}>
                          {activeRun.status}
                        </span>
                      </div>
                      
                      {/* Live metrics */}
                      <div className="stats-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: "1rem", marginBottom: "1rem" }}>
                        <div style={{ background: "rgba(255,255,255,0.01)", border: "1px solid var(--glass-border)", borderRadius: "var(--radius-md)", padding: "0.75rem", textAlign: "center" }}>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>COMPLETED</div>
                          <div style={{ fontSize: "1.2rem", fontWeight: "bold" }}>
                            {activeRun.metrics.success + activeRun.metrics.failed} / {activeRun.metrics.total}
                          </div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,0.01)", border: "1px solid var(--glass-border)", borderRadius: "var(--radius-md)", padding: "0.75rem", textAlign: "center" }}>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>FAILED</div>
                          <div style={{ fontSize: "1.2rem", fontWeight: "bold", color: "var(--accent-rose)" }}>
                            {activeRun.metrics.failed}
                          </div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,0.01)", border: "1px solid var(--glass-border)", borderRadius: "var(--radius-md)", padding: "0.75rem", textAlign: "center" }}>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>BUGS</div>
                          <div style={{ fontSize: "1.2rem", fontWeight: "bold", color: "var(--accent-purple)" }}>
                            {activeRun.metrics.bugs}
                          </div>
                        </div>
                      </div>

                      {/* Progress bar */}
                      <div style={{ width: "100%", height: "6px", background: "rgba(255, 255, 255, 0.05)", borderRadius: "10px", overflow: "hidden" }}>
                        <div style={{ width: `${activeRun.progress}%`, height: "100%", background: "linear-gradient(90deg, var(--accent-purple), var(--accent-cyan))", transition: "width 0.3s ease" }} />
                      </div>
                    </div>

                    <div className="live-tasks-board">
                      {activeRun.tasks.map((task) => (
                        <div key={task.id} className={`live-task-card ${task.status}`}>
                          <div className="task-card-header">
                            <span className="task-name">{task.id}</span>
                            <span className="task-agent">{task.agent}:{task.tool}</span>
                            <span className={`badge ${
                              task.status === "completed" ? "badge-success" :
                              task.status === "failed" ? "badge-rose" :
                              task.status === "running" ? "badge-cyan" : "badge-purple"
                            }`}>
                              {task.status}
                            </span>
                          </div>
                          
                          <div className="task-desc">
                            Input: <code style={{ color: "var(--accent-cyan)", background: "rgba(0,0,0,0.2)", padding: "0.1rem 0.3rem", borderRadius: "3px" }}>
                              {JSON.stringify(task.input)}
                            </code>
                          </div>

                          {task.error && (
                            <div className="task-error-box">
                              Error: {task.error.message || "Execution exception occurred."}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {activeRun.status !== "running" && (
                      <button 
                        className="btn btn-secondary" 
                        style={{ marginTop: "1rem" }}
                        onClick={() => setActiveRun(prev => ({ ...prev, status: "idle" }))}
                      >
                        ↩️ Reset Board
                      </button>
                    )}
                  </div>

                  {/* Right live terminal console */}
                  <div className="execution-right">
                    <div className="live-logs-container">
                      <div className="live-logs-header">
                        <span>Streaming Execution Logs</span>
                        <span>console</span>
                      </div>
                      
                      <div className="live-logs-stream">
                        {activeRun.logs.map((log, index) => (
                          <div key={index} className="log-line">
                            {log}
                          </div>
                        ))}
                        <div ref={logsEndRef} />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RUNS CATALOG */}
          {activeTab === "runs-catalog" && (
            <div className="glass-card">
              {runs.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon">📂</div>
                  <h3>No executions found</h3>
                  <p className="empty-state-text">
                    Launch a workflow from the Task Board to persist a local report database snapshot.
                  </p>
                </div>
              ) : (
                <div className="catalog-table-wrapper">
                  <table className="catalog-table">
                    <thead>
                      <tr>
                        <th>Run ID</th>
                        <th>Created At</th>
                        <th>Status</th>
                        <th>Pass Rate</th>
                        <th>Metric (P/F/T)</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => (
                        <tr key={run.runId}>
                          <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{run.runId}</td>
                          <td style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                            {run.createdAt ? new Date(run.createdAt).toLocaleString() : "Unknown"}
                          </td>
                          <td>
                            <span className={`badge ${
                              run.status === "completed" ? "badge-success" : "badge-rose"
                            }`}>
                              {run.status}
                            </span>
                          </td>
                          <td style={{ fontWeight: 600 }}>{run.metrics?.passRate}%</td>
                          <td>
                            {run.metrics?.passed} / {run.metrics?.failed} / {run.metrics?.total}
                          </td>
                          <td>
                            <div className="catalog-actions">
                              <button 
                                className="btn btn-secondary" 
                                style={{ padding: "0.4rem 0.75rem", fontSize: "0.8rem" }}
                                onClick={() => handleOpenFolder(run.runId)}
                                title="Open output directory containing report bundles"
                              >
                                📂 Folder
                              </button>
                              <button 
                                className="btn btn-secondary" 
                                style={{ padding: "0.4rem 0.75rem", fontSize: "0.8rem" }}
                                onClick={() => handleGenerateReport(run.runId, "excel")}
                              >
                                📊 Excel
                              </button>
                              <button 
                                className="btn btn-secondary" 
                                style={{ padding: "0.4rem 0.75rem", fontSize: "0.8rem" }}
                                onClick={() => handleGenerateReport(run.runId, "pdf")}
                              >
                                📕 PDF
                              </button>
                              <button 
                                className="btn btn-secondary" 
                                style={{ padding: "0.4rem 0.75rem", fontSize: "0.8rem" }}
                                onClick={() => handleGenerateReport(run.runId, "html")}
                              >
                                🌐 HTML
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: BUG TRACKER */}
          {activeTab === "bug-tracker" && (
            <div className="glass-card">
              {bugs.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon">🐞</div>
                  <h3>No bugs captured yet</h3>
                  <p className="empty-state-text">
                    Workflow run failures are analyzed by BugAgent and deduplicated bugs are logged here.
                  </p>
                </div>
              ) : (
                <div className="bug-list">
                  {bugs.map((bug) => (
                    <div key={bug.id} className="bug-card">
                      <div className="bug-header">
                        <div className="bug-title-section">
                          <span className="bug-id">{bug.id}</span>
                          <h3 className="bug-title">{bug.title}</h3>
                        </div>
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                          <span className={`badge ${
                            bug.severity === "high" || bug.severity === "critical" ? "badge-rose" :
                            bug.severity === "medium" ? "badge-warning" : "badge-purple"
                          }`}>
                            Severity: {bug.severity}
                          </span>
                          <span className="badge badge-cyan">
                            Impact: {bug.impactScore}/10
                          </span>
                        </div>
                      </div>

                      <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                        {bug.description}
                      </p>

                      <div className="bug-body">
                        <div className="bug-meta-column">
                          <div className="bug-detail-row">
                            <span className="bug-detail-label">Origin Run ID</span>
                            <span className="bug-detail-value" style={{ fontFamily: "monospace" }}>{bug.runId}</span>
                          </div>
                          <div className="bug-detail-row">
                            <span className="bug-detail-label">Failing Task ID</span>
                            <span className="bug-detail-value" style={{ fontFamily: "monospace" }}>{bug.taskId}</span>
                          </div>
                        </div>

                        <div>
                          <span className="bug-detail-label" style={{ marginBottom: "0.5rem", display: "block" }}>
                            Reproduction Steps
                          </span>
                          <div className="reproduction-steps">
                            {bug.reproductionSteps && bug.reproductionSteps.length > 0 ? (
                              bug.reproductionSteps.map((step: string, sIdx: number) => (
                                <div key={sIdx} className="reproduction-step-item">
                                  <span className="reproduction-step-num">{sIdx + 1}.</span>
                                  <span>{step}</span>
                                </div>
                              ))
                            ) : (
                              <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                                No steps provided.
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CONFIGURATION */}
          {activeTab === "config" && (
            <div className="glass-card">
              <form onSubmit={handleSaveConfig}>
                <h3 style={{ marginBottom: "1.5rem", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "0.5rem" }}>
                  Execution Preferences
                </h3>
                
                <div className="form-group" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <input
                    type="checkbox"
                    id="headless-mode"
                    checked={config.browser.headless}
                    onChange={(e) => setConfig({
                      ...config,
                      browser: { ...config.browser, headless: e.target.checked }
                    })}
                  />
                  <label htmlFor="headless-mode" style={{ cursor: "pointer", fontWeight: 600 }}>
                    Run Browser in Headless Mode
                  </label>
                </div>
                <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "-1rem", marginBottom: "1.5rem" }}>
                  When enabled, chromium executes tasks in the background without launching window renders.
                </p>

                <div className="form-group">
                  <label className="form-label" htmlFor="viewport-dimensions">Browser Viewport Size</label>
                  <select
                    id="viewport-dimensions"
                    className="form-control"
                    value={config.browser.viewport}
                    onChange={(e) => setConfig({
                      ...config,
                      browser: { ...config.browser, viewport: e.target.value }
                    })}
                  >
                    <option value="1280x720">1280 x 720 (Standard HD)</option>
                    <option value="1920x1080">1920 x 1080 (Full HD)</option>
                    <option value="800x600">800 x 600 (Legacy Mobile)</option>
                  </select>
                </div>

                <h3 style={{ margin: "2.5rem 0 1.5rem 0", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "0.5rem" }}>
                  Local LLM Server Options
                </h3>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="ollama-host">Ollama Server Endpoint</label>
                    <input
                      type="text"
                      id="ollama-host"
                      className="form-control"
                      value={config.llm.endpoint}
                      onChange={(e) => setConfig({
                        ...config,
                        llm: { ...config.llm, endpoint: e.target.value }
                      })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="ollama-model">Ollama Model Tag</label>
                    <input
                      type="text"
                      id="ollama-model"
                      className="form-control"
                      value={config.llm.model}
                      onChange={(e) => setConfig({
                        ...config,
                        llm: { ...config.llm, model: e.target.value }
                      })}
                    />
                  </div>
                </div>

                <div style={{ marginTop: "2rem", display: "flex", gap: "1rem" }}>
                  <button type="submit" className="btn btn-primary">
                    💾 Save Preferences
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={loadAppConfig}>
                    Reset
                  </button>
                </div>
              </form>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}
