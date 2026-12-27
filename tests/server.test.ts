import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NeuroInfoApiClient } from "@neuroinfoapi-client/bun";
import { createMockServer, type MockServerInstance } from "../src/server";

describe("NIA Mock Test Server", () => {
  let tmpStateDir: string;
  let instance: MockServerInstance;
  let baseUrl: string;
  let client: NeuroInfoApiClient;

  beforeAll(async () => {
    tmpStateDir = await mkdtemp(join(tmpdir(), "nia-mock-test-"));
    instance = await createMockServer({ host: "127.0.0.1", port: 0, stateDir: tmpStateDir });
    baseUrl = `http://127.0.0.1:${instance.port}`;
    client = new NeuroInfoApiClient("test-token", {
      apiBaseUrl: `127.0.0.1:${instance.port}/api/v2`,
      useTls: false,
    });
  });

  afterAll(async () => {
    await instance.stop();
    await rm(tmpStateDir, { recursive: true, force: true });
  });

  test("health, info, and geterror endpoints", async () => {
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    expect(health).toEqual({ status: "ok", service: "nia-mock-test-server" });

    const info = await fetch(`${baseUrl}/api/info`).then((r) => r.json());
    expect((info as { data: { latestVersion: string } }).data.latestVersion).toBe("v2");

    const errRes = await fetch(`${baseUrl}/api/test/geterror?code=AP1`);
    expect(errRes.status).toBe(418);
    const errBody = (await errRes.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe("AP1");
  });

  test("UI assets are served and path traversal is blocked", async () => {
    const rootRes = await fetch(`${baseUrl}/`, { redirect: "manual" });
    expect(rootRes.status).toBe(302);
    expect(rootRes.headers.get("location")).toBe("/ui");

    const htmlRes = await fetch(`${baseUrl}/ui`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");

    for (const [asset, mime] of [
      ["/ui/style.css", "text/css"],
      ["/ui/app.js", "application/javascript"],
      ["/ui/editor.js", "application/javascript"],
      ["/ui/examples.js", "application/javascript"],
    ]) {
      const res = await fetch(`${baseUrl}${asset}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain(mime);
    }

    const traversal = await fetch(`${baseUrl}/ui/../index.ts`);
    expect([403, 404]).toContain(traversal.status);
  });

  test("public and protected REST endpoints work with @neuroinfoapi-client/bun", async () => {
    const stream = await client.getCurrentStream();
    expect(stream.error).toBeNull();
    expect(stream.data?.isLive).toBe(true);

    const archive = await client.getStreamArchive({ limit: 5 });
    expect(archive.error).toBeNull();
    expect(archive.data?.length).toBeGreaterThan(0);

    const latest = await client.getLatestSchedule();
    expect(latest.error).toBeNull();
    expect(latest.data?.schedule.length).toBeGreaterThan(0);

    const subathons = await client.getCurrentSubathons();
    expect(subathons.error).toBeNull();
    expect(subathons.data?.length).toBeGreaterThan(0);

    const blog = await client.getBlogFeed();
    expect(blog.error).toBeNull();
    expect(blog.data?.entries.length).toBeGreaterThan(0);

    const products = await client.getShopProducts("EUR");
    expect(products.error).toBeNull();
    expect(products.data?.[0]?.variants[0]?.price.currencyCode).toBe("EUR");

    const xFeed = await client.getXFeed("NeurosamaAI");
    expect(xFeed.error).toBeNull();
    expect(Array.isArray(xFeed.data)).toBe(true);
  });

  test("protected endpoints reject missing Authorization header with AU1", async () => {
    const res = await fetch(`${baseUrl}/api/v2/shop/products`);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("AU1");
  });

  test("WebSocket ticket auth, subscribe, and admin emit broadcast", async () => {
    const ticketRes = await fetch(`${baseUrl}/api/v2/ws/ticket`, {
      headers: { Authorization: "Bearer ws-test-token" },
    });
    expect(ticketRes.status).toBe(200);
    const { data } = (await ticketRes.json()) as { data: { ticket: string } };
    expect(data.ticket).toBeTruthy();

    const received: Array<{ type: string; data: Record<string, unknown> }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${instance.port}/api/v2/ws?ticket=${data.ticket}`);

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("WS test timeout")), 5000);
      ws.onmessage = async (event) => {
        const msg = JSON.parse(String(event.data)) as { type: string; data: Record<string, unknown> };
        received.push(msg);

        if (msg.type === "welcome") {
          ws.send(JSON.stringify({ type: "addEvent", data: { eventType: "streamUpdate" } }));
        } else if (msg.type === "addSuccess") {
          await fetch(`${baseUrl}/api/v2/__test/emit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ eventType: "streamUpdate", eventData: { title: "Refactored!" } }),
          });
        } else if (msg.type === "event") {
          clearTimeout(timeout);
          ws.close();
          resolve();
        }
      };
      ws.onerror = (err) => {
        clearTimeout(timeout);
        reject(err);
      };
    });

    expect(received.map((m) => m.type)).toEqual(["welcome", "addSuccess", "event"]);
    expect(received[2]?.data.eventType).toBe("streamUpdate");
  });

  test("admin state endpoints update and reset state", async () => {
    const patchRes = await fetch(`${baseUrl}/api/v2/__test/twitch/stream`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isLive: false, title: "Offline test" }),
    });
    expect(patchRes.status).toBe(200);

    const stream = await client.getCurrentStream();
    expect(stream.data?.isLive).toBe(false);

    const resetRes = await fetch(`${baseUrl}/api/v2/__test/reset`, { method: "POST" });
    expect(resetRes.status).toBe(200);

    const afterReset = await client.getCurrentStream();
    expect(afterReset.data?.isLive).toBe(true);
  });
});
