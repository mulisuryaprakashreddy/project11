import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AdminGuard, AuthService } from "../services/auth.service";
@Controller("api/admin/teachers")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private accounts: AuthService) {}
  @Get() list() {
    return this.accounts.teachers();
  }
  @Post() add(@Body() body: Record<string, unknown>) {
    return this.accounts.register(body);
  }
  @Delete(":id") remove(@Param("id") id: string) {
    return this.accounts.remove(id);
  }
}
