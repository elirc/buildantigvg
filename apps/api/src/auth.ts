import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  HttpCode,
  HttpException,
  Injectable,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Request } from "express";
import { z } from "zod";
import { Database } from "./db";
import { hashPassword, verifyPassword } from "./password";
export type Actor = {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  tenantName: string;
};
export type ActorRequest = Request & { actor: Actor };
const credentials = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(200),
  })
  .strict();
@Injectable()
export class AuthService {
  private readonly jwt = new JwtService();
  private readonly secret: string;
  private readonly attempts = new Map<
    string,
    { count: number; until: number }
  >();
  private readonly dummy = hashPassword("unmatched-account-timing-placeholder");
  constructor(private readonly db: Database) {
    this.secret = process.env.JWT_SECRET ?? "";
    if (this.secret.length < 32 || this.secret.startsWith("replace-"))
      throw new Error("Set JWT_SECRET to at least 32 random characters.");
  }
  private limit(key: string) {
    const now = Date.now();
    for (const [id, item] of this.attempts)
      if (item.until <= now) this.attempts.delete(id);
    if (!this.attempts.has(key) && this.attempts.size >= 10000)
      throw new HttpException("Sign-in temporarily busy.", 429);
    const item = this.attempts.get(key) ?? { count: 0, until: now + 60000 };
    item.count++;
    this.attempts.set(key, item);
    if (item.count > 20)
      throw new HttpException(
        "Too many sign-in attempts. Try again in one minute.",
        429,
      );
  }
  async login(body: unknown, address: string) {
    this.limit(address);
    const input = credentials.parse(body);
    const user = await this.db.user.findUnique({
      where: { email: input.email },
      include: { tenant: true },
    });
    const valid = await verifyPassword(
      input.password,
      user?.passwordHash ?? (await this.dummy),
    );
    if (!valid || !user || user.status !== "ACTIVE")
      throw new UnauthorizedException("Email or password is incorrect.");
    if (
      !user.tenant ||
      user.tenant.status !== "ACTIVE" ||
      !["INTERNAL_OPS", "CLIENT_ADMIN", "CLIENT_HR"].includes(user.role)
    )
      throw new ForbiddenException(
        "This account has no active operations workspace.",
      );
    const actor = {
      id: user.id,
      tenantId: user.tenant.id,
      email: user.email,
      role: user.role,
      tenantName: user.tenant.name,
    };
    return {
      token: await this.jwt.signAsync(
        { sub: user.id },
        {
          secret: this.secret,
          algorithm: "HS256",
          expiresIn: "30m",
          issuer: "globalworkforce-local",
          audience: "operations-ui",
        },
      ),
      actor,
    };
  }
  async authenticate(header: string | undefined): Promise<Actor> {
    const match = header?.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
    if (!match || match[1].length > 4096)
      throw new UnauthorizedException("Sign in to continue.");
    let claims: { sub?: unknown };
    try {
      claims = await this.jwt.verifyAsync(match[1], {
        secret: this.secret,
        algorithms: ["HS256"],
        issuer: "globalworkforce-local",
        audience: "operations-ui",
      });
    } catch {
      throw new UnauthorizedException(
        "Session expired or invalid. Sign in again.",
      );
    }
    if (typeof claims.sub !== "string") throw new UnauthorizedException();
    const user = await this.db.user.findUnique({
      where: { id: claims.sub },
      include: { tenant: true },
    });
    if (
      !user ||
      user.status !== "ACTIVE" ||
      !user.tenant ||
      user.tenant.status !== "ACTIVE"
    )
      throw new UnauthorizedException("Account or workspace is inactive.");
    if (!["INTERNAL_OPS", "CLIENT_ADMIN", "CLIENT_HR"].includes(user.role))
      throw new ForbiddenException("Operations role required.");
    return {
      id: user.id,
      tenantId: user.tenant.id,
      email: user.email,
      role: user.role,
      tenantName: user.tenant.name,
    };
  }
}
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ActorRequest>();
    request.actor = await this.auth.authenticate(request.headers.authorization);
    return true;
  }
}
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Post("login")
  @HttpCode(200)
  login(@Body() body: unknown, @Req() req: Request) {
    return this.auth.login(body, req.socket.remoteAddress ?? "unknown");
  }
}
