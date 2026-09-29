import { NestFactory } from "@nestjs/core";
import { json, Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { AppModule } from "./app.module";
import { ApiErrors } from "./errors";
export async function createApp() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    logger: process.env.NODE_ENV === "test" ? false : ["error", "warn", "log"],
  });
  app.setGlobalPrefix("api");
  app.use(
    (
      req: Request & { requestId?: string },
      res: Response,
      next: NextFunction,
    ) => {
      req.requestId = randomUUID();
      res.setHeader("X-Request-Id", req.requestId);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      next();
    },
  );
  app.use(json({ limit: "32kb", strict: true }));
  app.useGlobalFilters(new ApiErrors());
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? "http://127.0.0.1:5173",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    exposedHeaders: ["X-Request-Id", "Location"],
  });
  app.enableShutdownHooks();
  await app.init();
  return app;
}
