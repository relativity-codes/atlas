import { ReportState } from "@atlas/core";

export class DashboardRenderer {
  /**
   * Generates a fully styling self-contained live dashboard HTML based on the current state.
   */
  static render(state: ReportState): string {
    const total = state.metrics.total;
    const passed = state.metrics.passed;
    const failed = state.metrics.failed;
    const running = state.metrics.running;
    const pending = state.metrics.pending;
    const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;
    
    // Status text color
    let statusColor = "#94a3b8"; // grey
    if (state.status === "completed") statusColor = "#10b981"; // green
    if (state.status === "failed") statusColor = "#ef4444"; // red
    if (state.status === "running") statusColor = "#3b82f6"; // blue

    // Render task cards
    const taskCards = Object.entries(state.tasks)
      .map(([id, t]) => {
        let border = "border-slate-800";
        let glow = "";
        let statusText = t.status.toUpperCase();
        if (t.status === "success") {
          border = "border-emerald-500/50";
          glow = "shadow-[0_0_15px_rgba(16,185,129,0.1)]";
        } else if (t.status === "failed") {
          border = "border-rose-500/50";
          glow = "shadow-[0_0_15px_rgba(239,68,68,0.1)]";
        } else if (t.status === "running") {
          border = "border-blue-500/50";
          glow = "shadow-[0_0_15px_rgba(59,130,246,0.2)] animate-pulse";
        }

        const errorHtml = t.error 
          ? `<div class="mt-3 p-2 bg-rose-950/40 border border-rose-900/50 rounded text-rose-300 text-xs font-mono overflow-auto">${t.error}</div>`
          : "";

        return `
          <div class="p-4 bg-slate-900/60 border ${border} ${glow} rounded-xl backdrop-blur-md transition-all duration-300 hover:scale-[1.02]">
            <div class="flex items-center justify-between">
              <span class="font-mono text-sm text-slate-200">${id}</span>
              <span class="text-xs px-2.5 py-0.5 rounded-full font-bold uppercase ${
                t.status === "success" ? "bg-emerald-500/20 text-emerald-400" :
                t.status === "failed" ? "bg-rose-500/20 text-rose-400" :
                t.status === "running" ? "bg-blue-500/20 text-blue-400" :
                "bg-slate-800 text-slate-400"
              }">${statusText}</span>
            </div>
            <div class="mt-2 text-xs text-slate-400 flex justify-between">
              <span>Agent: <strong class="text-slate-300">${t.agent}</strong></span>
              <span>Tool: <strong class="text-slate-300">${t.tool}</strong></span>
            </div>
            ${errorHtml}
          </div>
        `;
      })
      .join("\n");

    // Render timeline events
    const timelineEvents = state.timeline
      .slice(-10) // show last 10 events
      .reverse()
      .map(e => {
        return `
          <div class="flex items-start space-x-3 text-xs py-2 border-b border-slate-800/50">
            <span class="text-slate-500 font-mono">${new Date(e.timestamp).toLocaleTimeString()}</span>
            <span class="font-bold uppercase ${
              e.eventType.includes("COMPLETED") || e.eventType.includes("PASSED") ? "text-emerald-400" :
              e.eventType.includes("FAILED") ? "text-rose-400" :
              "text-blue-400"
            }">${e.eventType}</span>
            <span class="text-slate-300 font-mono text-[11px]">${e.taskId} (${e.agent})</span>
          </div>
        `;
      })
      .join("\n");

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Atlas v4 - Live Execution Dashboard</title>
        <meta http-equiv="refresh" content="2">
        <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;800&family=JetBrains+Mono&display=swap" rel="stylesheet">
        <style>
          :root {
            --bg-grad: radial-gradient(circle at top, #0f172a 0%, #020617 100%);
          }
          body {
            margin: 0;
            padding: 0;
            background: var(--bg-grad);
            color: #cbd5e1;
            font-family: 'Outfit', sans-serif;
            min-height: 100vh;
          }
          header {
            border-bottom: 1px solid rgba(255, 255, 255, 0.05);
            background: rgba(15, 23, 42, 0.4);
            backdrop-filter: blur(12px);
          }
          .glass-panel {
            background: rgba(15, 23, 42, 0.3);
            border: 1px solid rgba(255, 255, 255, 0.03);
            backdrop-filter: blur(8px);
          }
          .glow-text {
            text-shadow: 0 0 20px rgba(59, 130, 246, 0.3);
          }
        </style>
        <script>
          window.addEventListener('beforeunload', () => {
            localStorage.setItem('scrollpos', window.scrollY);
          });
          window.addEventListener('load', () => {
            const pos = localStorage.getItem('scrollpos');
            if (pos) {
              window.scrollTo(0, parseInt(pos, 10));
              localStorage.removeItem('scrollpos');
            }
          });
        </script>
      </head>
      <body class="p-6">
        <div class="max-w-7xl mx-auto">
          <header class="p-6 rounded-3xl mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <div class="flex items-center space-x-3">
                <span style="height: 12px; width: 12px; border-radius: 50%; background-color: ${statusColor};" class="${state.status === 'running' ? 'animate-ping' : ''}"></span>
                <span class="text-xs uppercase font-bold tracking-widest text-slate-400">Live Stream</span>
              </div>
              <h1 class="text-3xl font-extrabold text-white mt-1 tracking-tight glow-text">Atlas <span class="text-blue-500">v4</span> Execution</h1>
              <p class="text-xs font-mono text-slate-400 mt-1">Run ID: ${state.runId}</p>
            </div>
            <div class="flex items-center space-x-8">
              <div class="text-center">
                <div class="text-3xl font-extrabold text-white">${passRate}%</div>
                <div class="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-1">Pass Rate</div>
              </div>
              <div class="text-center">
                <div class="text-3xl font-extrabold text-emerald-400">${passed}</div>
                <div class="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-1">Passed</div>
              </div>
              <div class="text-center">
                <div class="text-3xl font-extrabold text-rose-400">${failed}</div>
                <div class="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-1">Failed</div>
              </div>
              <div class="text-center">
                <div class="text-3xl font-extrabold text-blue-400">${running}</div>
                <div class="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-1">Running</div>
              </div>
            </div>
          </header>

          <div class="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div class="lg:col-span-2 space-y-6">
              <h2 class="text-xl font-bold text-white flex items-center justify-between">
                <span>Task Board</span>
                <span class="text-xs text-slate-400 font-normal">Total tasks: ${total}</span>
              </h2>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${taskCards || '<div class="text-slate-500 col-span-2 py-8 text-center">No tasks running yet.</div>'}
              </div>
            </div>

            <div class="space-y-6">
              <h2 class="text-xl font-bold text-white">Execution Log</h2>
              <div class="glass-panel p-5 rounded-2xl max-h-[400px] overflow-auto font-mono">
                ${timelineEvents || '<div class="text-slate-500 py-4 text-center">Waiting for events...</div>'}
              </div>

              <h2 class="text-xl font-bold text-white mt-8">System Metrics</h2>
              <div class="glass-panel p-5 rounded-2xl space-y-3 text-xs">
                <div class="flex justify-between">
                  <span class="text-slate-400">Status</span>
                  <span class="font-bold uppercase" style="color: ${statusColor}">${state.status}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-400">Started At</span>
                  <span class="font-mono text-slate-300">${new Date(state.startedAt).toLocaleTimeString()}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-400">Last Snapshot</span>
                  <span class="font-mono text-slate-300">${new Date(state.lastSnapshot).toLocaleTimeString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;
  }
}
