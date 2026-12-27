import {
  ALL_EVENT_TYPES,
  isWsEventType,
  type ConnectionData,
  type WsEventDataMap,
  type WsEventType,
  type WsInvalidReason,
} from "../core/contracts";

const EVENT_TOPIC_PREFIX = "sub.event:";

function encode(type: string, data: Record<string, unknown>): string {
  return JSON.stringify({ type, data });
}

export class WsHub {
  private readonly connections = new Set<Bun.ServerWebSocket<ConnectionData>>();
  private readonly connectionsByAuth = new Map<string, number>();
  private readonly decoder = new TextDecoder();

  onOpen(ws: Bun.ServerWebSocket<ConnectionData>): void {
    this.connections.add(ws);
    this.connectionsByAuth.set(ws.data.authKey, (this.connectionsByAuth.get(ws.data.authKey) ?? 0) + 1);
    ws.send(encode("welcome", { sessionId: ws.data.sessionId }));
  }

  onClose(ws: Bun.ServerWebSocket<ConnectionData>): void {
    this.connections.delete(ws);

    const current = this.connectionsByAuth.get(ws.data.authKey) ?? 1;
    if (current <= 1) this.connectionsByAuth.delete(ws.data.authKey);
    else this.connectionsByAuth.set(ws.data.authKey, current - 1);
  }

  onMessage(ws: Bun.ServerWebSocket<ConnectionData>, raw: string | BufferSource): void {
    const text = typeof raw === "string" ? raw : this.decoder.decode(raw);

    let parsed: { type?: unknown; data?: { eventType?: unknown } };
    try {
      parsed = JSON.parse(text) as { type?: unknown; data?: { eventType?: unknown } };
    } catch {
      this.sendInvalid(ws, "malformed", "Could not parse message.");
      return;
    }

    if (!parsed || typeof parsed.type !== "string") {
      this.sendInvalid(ws, "malformed", "Message type is missing.");
      return;
    }

    switch (parsed.type) {
      case "addEvent": {
        const eventType = this.validateEventType(ws, parsed.data?.eventType);
        if (!eventType) return;
        const subscribed = this.addSubscription(ws, eventType);
        ws.send(encode("addSuccess", { eventType, subscribed }));
        return;
      }

      case "removeEvent": {
        const eventType = this.validateEventType(ws, parsed.data?.eventType);
        if (!eventType) return;
        const unsubscribed = this.removeSubscription(ws, eventType);
        ws.send(encode("removeSuccess", { eventType, unsubscribed }));
        return;
      }

      case "listEvents": {
        const subscribedEvents = ALL_EVENT_TYPES.filter((eventType) => ws.subscriptions.includes(EVENT_TOPIC_PREFIX + eventType));
        ws.send(encode("listEvents", { subscribedEvents, availableEvents: [...ALL_EVENT_TYPES] }));
        return;
      }

      case "ping": {
        ws.send(encode("pong", {}));
        return;
      }

      default:
        this.sendInvalid(ws, "malformed", `Unknown message type: ${parsed.type}`);
    }
  }

  broadcast<T extends WsEventType>(eventType: T, eventData: WsEventDataMap[T], timestamp: number = Date.now()): void {
    if (!isWsEventType(eventType)) return;

    const topic = EVENT_TOPIC_PREFIX + eventType;
    const message = encode("event", { eventType, eventData, timestamp });

    for (const ws of this.connections) {
      if (ws.subscriptions.includes(topic)) ws.send(message);
    }
  }

  getConnectionCount(): number {
    return this.connections.size;
  }

  getConnectionCountForAuth(authKey: string): number {
    return this.connectionsByAuth.get(authKey) ?? 0;
  }

  getSubscriptionCounts(): Record<WsEventType, number> {
    const counts = Object.fromEntries(ALL_EVENT_TYPES.map((eventType) => [eventType, 0])) as Record<WsEventType, number>;

    for (const ws of this.connections) {
      for (const eventType of ALL_EVENT_TYPES) {
        if (ws.subscriptions.includes(EVENT_TOPIC_PREFIX + eventType)) {
          counts[eventType] += 1;
        }
      }
    }

    return counts;
  }

  private validateEventType(ws: Bun.ServerWebSocket<ConnectionData>, raw: unknown): WsEventType | null {
    if (typeof raw !== "string" || raw.length === 0) {
      this.sendInvalid(ws, "missingEventtype", "Event type is required.");
      return null;
    }
    if (!isWsEventType(raw)) {
      this.sendInvalid(ws, "invalidEventtype", `Unknown event type: ${raw}`);
      return null;
    }
    return raw;
  }

  private addSubscription(ws: Bun.ServerWebSocket<ConnectionData>, eventType: WsEventType): boolean {
    const topic = EVENT_TOPIC_PREFIX + eventType;
    if (ws.subscriptions.includes(topic)) return false;
    ws.data.subscriptions.add(eventType);
    ws.subscribe(topic);
    return true;
  }

  private removeSubscription(ws: Bun.ServerWebSocket<ConnectionData>, eventType: WsEventType): boolean {
    const topic = EVENT_TOPIC_PREFIX + eventType;
    if (!ws.subscriptions.includes(topic)) return false;
    ws.data.subscriptions.delete(eventType);
    ws.unsubscribe(topic);
    return true;
  }

  private sendInvalid(ws: Bun.ServerWebSocket<ConnectionData>, reason: WsInvalidReason, message?: string): void {
    ws.send(encode("invalid", { reason, message }));
  }
}
