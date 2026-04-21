import { Event, EventType } from "../types/event";


class EventBus {
  private subscribers: Map<EventType, Set<any>>;
  private eventLog: Event[];
  private storage: any;
  
  constructor(storage: any) {
    this.subscribers = new Map();
    this.eventLog = [];
    this.storage = storage;
  }
  
  async emit(event: Event): Promise<void> {
    // 1. Assign sequence number
    event.sequence = this.eventLog.length;
    
    // 2. Store immediately (crash-safe)
    await this.storage.appendEvent(event);
    this.eventLog.push(event);
    
    // 3. Notify subscribers (async, non-blocking)
    const handlers = this.subscribers.get(event.eventType) || [];
    await Promise.allSettled(
      Array.from(handlers).map(h => h(event).catch((e: any) => console.error(e)))
    );
  }
  
  subscribe(eventType: EventType, handler: any): () => void {
    if (!this.subscribers.has(eventType)) {
      this.subscribers.set(eventType, new Set());
    }
    this.subscribers.get(eventType)!.add(handler);
    
    return () => this.subscribers.get(eventType)?.delete(handler);
  }
  
  async replay(runId: string): Promise<Event[]> {
    return this.storage.getEvents(runId);
  }
}
