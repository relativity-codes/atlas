import { Event, EventType, EventHandler } from "../types/event.js";
import { StorageAdapter } from "../types/storage.js";

export class EventBus {
  private subscribers: Map<EventType, Set<EventHandler>>;
  private eventLog: Event[];  // In-memory log
  private storage?: StorageAdapter;
  
  constructor(storage?: StorageAdapter) {
    this.subscribers = new Map();
    this.eventLog = [];
    this.storage = storage;
  }
  
  async emit(event: Event): Promise<void> {
    // 1. Assign sequence number
    if (event.sequence === undefined) {
      event.sequence = this.eventLog.length;
    }
    
    // 2. Store if storage adapter is registered
    if (this.storage) {
      await this.storage.appendEvent(event);
    }
    
    this.eventLog.push(event);
    
    // 3. Notify subscribers
    const handlers = this.subscribers.get(event.eventType);
    if (handlers) {
      // Execute handlers in parallel
      await Promise.allSettled(
        Array.from(handlers).map(handler => 
          handler(event).catch(err => {
            console.error(`Error in event handler for ${event.eventType}:`, err);
          })
        )
      );
    }
  }
  
  subscribe(eventType: EventType, handler: EventHandler): () => void {
    if (!this.subscribers.has(eventType)) {
      this.subscribers.set(eventType, new Set());
    }
    this.subscribers.get(eventType)!.add(handler);
    
    return () => {
      this.subscribers.get(eventType)?.delete(handler);
    };
  }
  
  async replay(runId: string): Promise<Event[]> {
    if (this.storage) {
      return this.storage.getEvents(runId);
    }
    return this.eventLog.filter(e => e.runId === runId);
  }
}
