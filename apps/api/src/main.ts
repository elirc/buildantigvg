import { existsSync } from "node:fs";
import { createApp } from "./app";
async function bootstrap() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT.");
  const app = await createApp();
  await app.listen(port, "127.0.0.1");
  console.log(`Operations API: http://127.0.0.1:${port}/api`);
}
bootstrap().catch(() => {
  console.error(
    "API startup failed. Check configuration and database connectivity.",
  );
  process.exitCode = 1;
});
