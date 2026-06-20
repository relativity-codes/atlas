import Database from "better-sqlite3";
import { Event, ReportState, StorageAdapter } from "@atlas/core";

export class SQLiteStorageAdapter implements StorageAdapter {
  private db: any;
  private dbPath: string;

  constructor(dbPath: string = ":memory:") {
    this.dbPath = dbPath;
  }

  async initialize(): Promise<void> {
    this.db = new Database(this.dbPath);
    // Create tables
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        runId TEXT,
        sequence INTEGER,
        eventType TEXT,
        taskId TEXT,
        agent TEXT,
        timestamp TEXT,
        payload TEXT,
        PRIMARY KEY (runId, sequence)
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        runId TEXT,
        timestamp TEXT,
        state TEXT,
        PRIMARY KEY (runId, timestamp)
      );
    `);
  }

  async appendEvent(event: Event): Promise<void> {
    if (!this.db) {
      await this.initialize();
    }
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO events (runId, sequence, eventType, taskId, agent, timestamp, payload)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      event.runId,
      event.sequence ?? 0,
      event.eventType,
      event.taskId,
      event.agent,
      event.timestamp,
      JSON.stringify(event.payload)
    );
  }

  async getEvents(runId: string): Promise<Event[]> {
    if (!this.db) {
      await this.initialize();
    }
    const stmt = this.db.prepare(`
      SELECT sequence, eventType, taskId, agent, timestamp, payload
      FROM events
      WHERE runId = ?
      ORDER BY sequence ASC
    `);
    const rows = stmt.all(runId) as any[];
    return rows.map(row => ({
      runId,
      sequence: row.sequence,
      eventType: row.eventType,
      taskId: row.taskId,
      agent: row.agent,
      timestamp: row.timestamp,
      payload: JSON.parse(row.payload)
    }));
  }

  async saveSnapshot(runId: string, snapshot: ReportState): Promise<void> {
    if (!this.db) {
      await this.initialize();
    }
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO snapshots (runId, timestamp, state)
      VALUES (?, ?, ?)
    `);
    stmt.run(
      runId,
      snapshot.lastSnapshot,
      JSON.stringify(snapshot)
    );
  }

  async getLatestSnapshot(runId: string): Promise<ReportState | null> {
    if (!this.db) {
      await this.initialize();
    }
    const stmt = this.db.prepare(`
      SELECT state
      FROM snapshots
      WHERE runId = ?
      ORDER BY timestamp DESC
      LIMIT 1
    `);
    const row = stmt.get(runId) as { state: string } | undefined;
    if (!row) {
      return null;
    }
    return JSON.parse(row.state) as ReportState;
  }

  async getAllLatestSnapshots(): Promise<ReportState[]> {
    if (!this.db) {
      await this.initialize();
    }
    const stmt = this.db.prepare(`
      SELECT s.state
      FROM snapshots s
      INNER JOIN (
        SELECT runId, MAX(timestamp) as maxTs
        FROM snapshots
        GROUP BY runId
      ) latest ON s.runId = latest.runId AND s.timestamp = latest.maxTs
    `);
    const rows = stmt.all() as { state: string }[];
    return rows.map(r => JSON.parse(r.state) as ReportState);
  }

  close(): void {
    if (this.db) {
      this.db.close();
    }
  }
}
