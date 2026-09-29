import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { Response, Request } from "express";
@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host
      .switchToHttp()
      .getRequest<Request & { requestId: string }>();
    let status = 500,
      message = "The operation failed. No success was confirmed.";
    if (error instanceof ZodError) {
      status = 400;
      message = error.issues
        .map((i) => `${i.path.join(".") || "request"}: ${i.message}`)
        .join("; ");
    } else if (error instanceof HttpException) {
      status = error.getStatus();
      const value = error.getResponse();
      message =
        typeof value === "string"
          ? value
          : ((value as { message?: string }).message ?? error.message);
    } else if (
      error &&
      typeof error === "object" &&
      "type" in error &&
      error.type === "entity.too.large"
    ) {
      status = 413;
      message = "Request body is too large.";
    } else if (
      error &&
      typeof error === "object" &&
      "type" in error &&
      error.type === "entity.parse.failed"
    ) {
      status = 400;
      message = "Malformed JSON body.";
    } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        status = 409;
        message = "A worker with this email already exists in this workspace.";
      } else if (error.code === "P2003") {
        status = 409;
        message = "Related records prevent this operation.";
      } else if (error.code === "P2025") {
        status = 404;
        message = "Record not found.";
      }
    }
    if (status === 500)
      console.error(
        JSON.stringify({
          requestId: request.requestId,
          error: "unhandled-api-error",
        }),
      );
    response
      .status(status)
      .json({ error: message, requestId: request.requestId });
  }
}
