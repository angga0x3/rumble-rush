import "dotenv/config";
import { RACE_CONFIG } from "@rumble-rush/shared";
import { createRumbleRushServer } from "./app";

const port = Number.parseInt(process.env.PORT ?? "2567", 10);
const host = process.env.HOST?.trim() || undefined;

const instance = createRumbleRushServer();

async function main() {
  await instance.listen(port, host);
  console.info(
    `[Rumble Rush Server] Listening on http://${host ?? "0.0.0.0"}:${port} (ws://) | room="race" | ${RACE_CONFIG.minPlayers}-${RACE_CONFIG.maxPlayers} players | ${RACE_CONFIG.tickRate}Hz sim / ${RACE_CONFIG.snapshotRate}Hz snap`,
  );
}

const handleSignal = (signal: string) => {
  console.info(`[Rumble Rush Server] Received ${signal}, shutting down...`);
  void instance.shutdown().finally(() => process.exit(0));
};

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));

void main().catch((err) => {
  console.error("[Rumble Rush Server] Fatal startup error:", err);
  process.exit(1);
});
