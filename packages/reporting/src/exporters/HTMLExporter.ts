import * as fs from "node:fs/promises";
import Handlebars from "handlebars";
import { ReportState } from "@atlas/core";

export class HTMLExporter {
  /**
   * Exports the execution run report state to a static HTML file compiled with Handlebars.
   */
  static async export(state: ReportState, outputPath: string): Promise<string> {
    const templateSource = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Atlas Run Report - {{runId}}</title>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;800&family=JetBrains+Mono&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg-grad: radial-gradient(circle at top, #0f172a 0%, #020617 100%);
      --emerald-glow: rgba(16, 185, 129, 0.15);
      --rose-glow: rgba(239, 68, 68, 0.15);
      --blue-glow: rgba(59, 130, 246, 0.2);
    }
    body {
      margin: 0;
      padding: 24px;
      background: var(--bg-grad);
      color: #cbd5e1;
      font-family: 'Outfit', sans-serif;
      min-height: 100vh;
    }
    .max-w-7xl {
      max-width: 80rem;
      margin: 0 auto;
    }
    header {
      background: rgba(15, 23, 42, 0.5);
      border: 1px solid rgba(255, 255, 255, 0.05);
      backdrop-filter: blur(12px);
      border-radius: 24px;
      padding: 24px;
      margin-bottom: 32px;
      display: flex;
      flex-direction: row;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px;
    }
    .header-info h1 {
      font-size: 2rem;
      font-weight: 800;
      color: #ffffff;
      margin: 0;
      letter-spacing: -0.025em;
    }
    .header-info p {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.8rem;
      color: #94a3b8;
      margin: 4px 0 0 0;
    }
    .status-badge {
      display: inline-block;
      height: 10px;
      width: 10px;
      border-radius: 50%;
      margin-right: 8px;
    }
    .status-completed { background-color: #10b981; }
    .status-failed { background-color: #ef4444; }
    .status-running { background-color: #3b82f6; }
    
    .stats-container {
      display: flex;
      gap: 32px;
    }
    .stat-box {
      text-align: center;
    }
    .stat-val {
      font-size: 2.25rem;
      font-weight: 800;
      color: #ffffff;
      line-height: 1;
    }
    .stat-val.passed { color: #34d399; }
    .stat-val.failed { color: #f87171; }
    .stat-val.running { color: #60a5fa; }
    .stat-label {
      font-size: 0.7rem;
      color: #94a3b8;
      text-transform: uppercase;
      font-weight: 700;
      margin-top: 6px;
      letter-spacing: 0.05em;
    }
    
    .grid {
      display: grid;
      grid-template-columns: 2fr 1fr;
      gap: 32px;
    }
    @media (max-width: 1024px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    
    .section-title {
      font-size: 1.25rem;
      font-weight: 700;
      color: #ffffff;
      margin: 0 0 16px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .section-subtitle {
      font-size: 0.8rem;
      font-weight: 400;
      color: #94a3b8;
    }
    
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 16px;
    }
    
    .card {
      background: rgba(15, 23, 42, 0.4);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 16px;
      padding: 16px;
      transition: all 0.3s ease;
    }
    .card:hover {
      transform: translateY(-2px);
      border-color: rgba(255, 255, 255, 0.1);
    }
    .card.success { border-color: rgba(16, 185, 129, 0.3); box-shadow: 0 0 15px var(--emerald-glow); }
    .card.failed { border-color: rgba(239, 68, 68, 0.3); box-shadow: 0 0 15px var(--rose-glow); }
    .card.running { border-color: rgba(59, 130, 246, 0.3); box-shadow: 0 0 15px var(--blue-glow); }
    
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }
    .task-id {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.85rem;
      color: #e2e8f0;
      font-weight: 600;
    }
    .badge {
      font-size: 0.65rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 2px 8px;
      border-radius: 9999px;
    }
    .badge.success { background: rgba(16, 185, 129, 0.2); color: #34d399; }
    .badge.failed { background: rgba(239, 68, 68, 0.2); color: #f87171; }
    .badge.running { background: rgba(59, 130, 246, 0.2); color: #60a5fa; }
    
    .card-meta {
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      color: #94a3b8;
    }
    .card-meta strong {
      color: #cbd5e1;
    }
    
    .error-box {
      margin-top: 12px;
      padding: 8px 12px;
      background: rgba(239, 68, 68, 0.05);
      border: 1px solid rgba(239, 68, 68, 0.2);
      border-radius: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.7rem;
      color: #f87171;
      overflow-x: auto;
    }
    
    .glass-panel {
      background: rgba(15, 23, 42, 0.3);
      border: 1px solid rgba(255, 255, 255, 0.03);
      border-radius: 20px;
      padding: 20px;
    }
    
    .timeline-log {
      max-height: 400px;
      overflow-y: auto;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.75rem;
    }
    .timeline-row {
      display: flex;
      padding: 8px 0;
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    }
    .time-col { color: #64748b; margin-right: 12px; }
    .type-col { font-weight: 700; width: 140px; }
    .type-col.completed { color: #34d399; }
    .type-col.failed { color: #f87171; }
    .type-col.started { color: #60a5fa; }
    .desc-col { color: #e2e8f0; }

    .bugs-panel {
      margin-top: 24px;
    }
    .bug-item {
      background: rgba(239, 68, 68, 0.03);
      border: 1px solid rgba(239, 68, 68, 0.15);
      border-radius: 16px;
      padding: 16px;
      margin-bottom: 12px;
    }
    .bug-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #f87171;
      margin-bottom: 4px;
    }
    .bug-meta {
      font-size: 0.75rem;
      color: #94a3b8;
      margin-bottom: 8px;
    }
    .bug-desc {
      font-size: 0.8rem;
      color: #cbd5e1;
    }
    .bug-steps {
      margin-top: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.75rem;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="max-w-7xl">
    <header>
      <div class="header-info">
        <div>
          <span class="status-badge status-{{status}}"></span>
          <span style="font-size: 0.75rem; font-weight: 700; text-transform: uppercase; color: #94a3b8;">{{status}}</span>
        </div>
        <h1>Atlas Run Report</h1>
        <p>Run ID: {{runId}}</p>
      </div>
      <div class="stats-container">
        <div class="stat-box">
          <div class="stat-val">{{metrics.passRate}}%</div>
          <div class="stat-label">Pass Rate</div>
        </div>
        <div class="stat-box">
          <div class="stat-val passed">{{metrics.passed}}</div>
          <div class="stat-label">Passed</div>
        </div>
        <div class="stat-box">
          <div class="stat-val failed">{{metrics.failed}}</div>
          <div class="stat-label">Failed</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">{{metrics.total}}</div>
          <div class="stat-label">Total</div>
        </div>
      </div>
    </header>

    <div class="grid">
      <div>
        <h2 class="section-title">
          <span>Task Board</span>
          <span class="section-subtitle">Total tasks: {{metrics.total}}</span>
        </h2>
        <div class="cards-grid">
          {{#each tasks}}
          <div class="card {{this.status}}">
            <div class="card-header">
              <span class="task-id">{{@key}}</span>
              <span class="badge {{this.status}}">{{this.status}}</span>
            </div>
            <div class="card-meta">
              <span>Agent: <strong>{{this.agent}}</strong></span>
              <span>Tool: <strong>{{this.tool}}</strong></span>
            </div>
            {{#if this.error}}
            <div class="error-box">{{this.error}}</div>
            {{/if}}
          </div>
          {{/each}}
        </div>

        {{#if bugs}}
        <div class="bugs-panel">
          <h2 class="section-title">Captured Bugs</h2>
          {{#each bugs}}
          <div class="bug-item">
            <div class="bug-title">[{{this.id}}] {{this.title}}</div>
            <div class="bug-meta">Severity: <strong>{{this.severity}}</strong> | Impact Score: <strong>{{this.impactScore}}</strong></div>
            <div class="bug-desc">{{this.description}}</div>
            <div class="bug-steps">Steps: {{joinSteps this.steps}}</div>
          </div>
          {{/each}}
        </div>
        {{/if}}
      </div>

      <div>
        <h2 class="section-title">Timeline Events</h2>
        <div class="glass-panel timeline-log">
          {{#each timeline}}
          <div class="timeline-row">
            <span class="time-col">{{timestamp}}</span>
            <span class="type-col">{{eventType}}</span>
            <span class="desc-col">{{taskId}} ({{agent}})</span>
          </div>
          {{/each}}
        </div>

        <h2 class="section-title" style="margin-top: 32px;">Run Details</h2>
        <div class="glass-panel" style="font-size: 0.8rem; line-height: 1.6;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span style="color: #94a3b8;">Started At</span>
            <span>{{startedAt}}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
            <span style="color: #94a3b8;">Completed At</span>
            <span>{{#if completedAt}}{{completedAt}}{{else}}N/A{{/if}}</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span style="color: #94a3b8;">Duration</span>
            <span>{{metrics.durationMs}} ms</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
    `;

    // Register helper for steps joining
    Handlebars.registerHelper("joinSteps", (steps: any[]) => {
      if (!steps) return "";
      return steps.map((s: any) => s && typeof s === 'object' ? s.action : String(s)).join(" -> ");
    });

    const template = Handlebars.compile(templateSource);
    const html = template(state);

    await fs.writeFile(outputPath, html, "utf-8");
    return outputPath;
  }
}
