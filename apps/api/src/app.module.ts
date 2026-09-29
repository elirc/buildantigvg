import { Module } from "@nestjs/common";
import { Database } from "./db";
import { AuthController, AuthGuard, AuthService } from "./auth";
import { Workers, WorkersController } from "./workers";
@Module({
  controllers: [AuthController, WorkersController],
  providers: [Database, AuthService, AuthGuard, Workers],
})
export class AppModule {}
