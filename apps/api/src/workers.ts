import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Response } from "express";
import { Database } from "./db";
import { Actor, ActorRequest, AuthGuard } from "./auth";
import * as input from "./validation";
const include = {
  company: { select: { id: true, name: true } },
} satisfies Prisma.WorkerInclude;
@Injectable()
export class Workers {
  constructor(private readonly db: Database) {}
  async list(actor: Actor, raw: unknown) {
    const { page, limit, q, status } = input.query.parse(raw);
    const where: Prisma.WorkerWhereInput = {
      tenantId: actor.tenantId,
      ...(status ? { employmentStatus: status } : {}),
      ...(q
        ? {
            OR: ["firstName", "lastName", "email"].map((key) => ({
              [key]: { contains: q, mode: "insensitive" },
            })),
          }
        : {}),
    };
    const [total, items] = await this.db.$transaction(
      [
        this.db.worker.count({ where }),
        this.db.worker.findMany({
          where,
          include,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total, page, limit };
  }
  async get(actor: Actor, id: string) {
    const worker = await this.db.worker.findFirst({
      where: { id: input.id.parse(id), tenantId: actor.tenantId },
      include,
    });
    if (!worker) throw new NotFoundException("Worker not found.");
    return worker;
  }
  async company(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
  ) {
    const found = await tx.company.findFirst({
      where: { id: companyId, tenantId, status: "ACTIVE" },
    });
    if (!found)
      throw new ConflictException(
        "Choose an active company in this workspace.",
      );
  }
  async audit(
    tx: Prisma.TransactionClient,
    actor: Actor,
    id: string,
    action: string,
    version: number,
  ) {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        entityType: "Worker",
        entityId: id,
        action,
        metadata: { version },
      },
    });
  }
  async create(actor: Actor, body: unknown) {
    const data = input.profile.parse(body);
    return this.db.$transaction(async (tx) => {
      await this.company(tx, actor.tenantId, data.companyId);
      const worker = await tx.worker.create({
        data: { ...data, tenantId: actor.tenantId },
        include,
      });
      await this.audit(tx, actor, worker.id, "WORKER_CREATED", worker.version);
      return worker;
    });
  }
  async update(actor: Actor, id: string, body: unknown) {
    input.id.parse(id);
    const { version, ...data } = input.update.parse(body);
    return this.db.$transaction(async (tx) => {
      const current = await tx.worker.findFirst({
        where: { id, tenantId: actor.tenantId },
      });
      if (!current) throw new NotFoundException("Worker not found.");
      if (current.employmentStatus === "TERMINATED")
        throw new ConflictException("Terminated profiles are read-only.");
      await this.company(tx, actor.tenantId, data.companyId);
      const result = await tx.worker.updateMany({
        where: {
          id,
          tenantId: actor.tenantId,
          version,
          employmentStatus: { not: "TERMINATED" },
        },
        data: { ...data, version: { increment: 1 } },
      });
      if (result.count !== 1)
        throw new ConflictException(
          "Worker changed elsewhere. Reload current data before retrying; keep your draft.",
        );
      const worker = await tx.worker.findUniqueOrThrow({
        where: { id },
        include,
      });
      await this.audit(tx, actor, id, "WORKER_UPDATED", worker.version);
      return worker;
    });
  }
  async transition(actor: Actor, id: string, body: unknown) {
    input.id.parse(id);
    const { version, status } = input.changeStatus.parse(body);
    return this.db.$transaction(async (tx) => {
      const current = await tx.worker.findFirst({
        where: { id, tenantId: actor.tenantId },
      });
      if (!current) throw new NotFoundException("Worker not found.");
      if (current.version !== version)
        throw new ConflictException(
          "Worker changed elsewhere. Reload before changing status.",
        );
      if (!input.transitions[current.employmentStatus].includes(status))
        throw new ConflictException("This status transition is not allowed.");
      const changed = await tx.worker.updateMany({
        where: {
          id,
          tenantId: actor.tenantId,
          version,
          employmentStatus: current.employmentStatus,
        },
        data: { employmentStatus: status, version: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException(
          "Worker changed elsewhere. Reload before changing status.",
        );
      const worker = await tx.worker.findUniqueOrThrow({
        where: { id },
        include,
      });
      await this.audit(tx, actor, id, `WORKER_${status}`, worker.version);
      return worker;
    });
  }
  async remove(actor: Actor, id: string, body: unknown) {
    input.id.parse(id);
    const { version } = input.deletion.parse(body);
    return this.db.$transaction(async (tx) => {
      const current = await tx.worker.findFirst({
        where: { id, tenantId: actor.tenantId },
      });
      if (!current) throw new NotFoundException("Worker not found.");
      if (current.employmentStatus !== "DRAFT" || current.userId)
        throw new ConflictException(
          "Only unlinked draft workers can be deleted.",
        );
      const result = await tx.worker.deleteMany({
        where: {
          id,
          tenantId: actor.tenantId,
          version,
          employmentStatus: "DRAFT",
          userId: null,
        },
      });
      if (result.count !== 1)
        throw new ConflictException(
          "Worker changed elsewhere. Reload before deleting.",
        );
      await this.audit(tx, actor, id, "WORKER_DELETED", version);
      return { id, deleted: true };
    });
  }
  async companies(actor: Actor) {
    return this.db.company.findMany({
      where: { tenantId: actor.tenantId, status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 100,
    });
  }
  async audits(actor: Actor) {
    return this.db.auditLog.findMany({
      where: { tenantId: actor.tenantId, entityType: "Worker" },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 30,
    });
  }
}
@Controller()
@UseGuards(AuthGuard)
export class WorkersController {
  constructor(private readonly workers: Workers) {}
  @Get("me") me(@Req() req: ActorRequest) {
    return req.actor;
  }
  @Get("companies") companies(@Req() req: ActorRequest) {
    return this.workers.companies(req.actor);
  }
  @Get("audit") audits(@Req() req: ActorRequest) {
    return this.workers.audits(req.actor);
  }
  @Get("workers") list(@Req() req: ActorRequest, @Query() q: unknown) {
    return this.workers.list(req.actor, q);
  }
  @Get("workers/:id") get(@Req() req: ActorRequest, @Param("id") id: string) {
    return this.workers.get(req.actor, id);
  }
  @Post("workers") async create(
    @Req() req: ActorRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const worker = await this.workers.create(req.actor, body);
    res.setHeader("Location", `/api/workers/${worker.id}`);
    return worker;
  }
  @Put("workers/:id") update(
    @Req() req: ActorRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.workers.update(req.actor, id, body);
  }
  @Post("workers/:id/status") @HttpCode(200) transition(
    @Req() req: ActorRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.workers.transition(req.actor, id, body);
  }
  @Delete("workers/:id") remove(
    @Req() req: ActorRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.workers.remove(req.actor, id, body);
  }
}
