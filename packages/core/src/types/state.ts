import { Event, AgentType } from "./event.js";

export interface LogEntry {
  timestamp: string;
  level: "debug" | "info" | "warn" | "error";
  message: string;
}

export interface Artifact {
  type: string;
  path: string;
  timestamp: string;
}

export interface TaskState {
  status: "pending" | "running" | "success" | "failed";
  agent: AgentType;
  tool: string;
  startedAt?: string;
  completedAt?: string;
  logs: LogEntry[];
  artifacts: Artifact[];
  error?: string;
}

export interface Bug {
  id: string;
  fingerprint: string;
  title: string;
  description: string;
  severity: "critical" | "high" | "medium" | "low";
  impactScore: number;
  steps: Array<{
    step: number;
    action: string;
    expected: string;
    actual: string;
  }>;
  attachments: string[];
  metadata: {
    createdAt: string;
    runId: string;
    environment: string;
    assignedTeam?: string;
  };
}

export interface Metrics {
  total: number;
  passed: number;
  failed: number;
  pending: number;
  running: number;
  passRate: number;
  durationMs: number;
}

export interface ReportState {
  runId: string;
  status: "running" | "failed" | "completed" | "partial";
  startedAt: string;
  completedAt?: string;
  tasks: Record<string, TaskState>;
  bugs: Bug[];
  metrics: Metrics;
  timeline: Event[];
  lastSnapshot: string;
}
