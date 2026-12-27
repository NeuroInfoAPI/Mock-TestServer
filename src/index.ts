import { createMockServer } from "./server";

async function main() {
  const instance = await createMockServer();

  let shuttingDown = false;
  const shutdown = async (reason: string, error?: unknown) => {
    if (shuttingDown) return;
    shuttingDown = true;

    if (error) {
      console.error(`[nia-mock] shutdown due to ${reason}`, error);
    } else {
      console.log(`[nia-mock] shutdown: ${reason}`);
    }

    try {
      await instance.stop();
    } catch (stopError) {
      console.error("[nia-mock] shutdown error", stopError);
    }

    process.exit(error ? 1 : 0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("uncaughtException", (error) => void shutdown("uncaughtException", error));
  process.on("unhandledRejection", (error) => void shutdown("unhandledRejection", error));

  console.log("[nia-mock] server running");
  console.log(`[nia-mock] UI: http://localhost:${instance.port}/ui`);
  console.log(`[nia-mock] REST: http://localhost:${instance.port}/api/v2`);
  console.log(`[nia-mock] WS: ws://localhost:${instance.port}/api/v2/ws`);
  console.log(`[nia-mock] Ticket: http://localhost:${instance.port}/api/v2/ws/ticket`);
}

void main();
