import { Event } from "./event.js";
import { ReportState } from "./state.js";

export interface StorageAdapter {
  appendEvent(event: Event): Promise<void>;
  getEvents(runId: string): Promise<Event[]>;
  saveSnapshot(runId: string, snapshot: ReportState): Promise<void>;
}
