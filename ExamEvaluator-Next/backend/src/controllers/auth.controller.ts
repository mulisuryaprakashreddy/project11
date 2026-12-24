import { Body, Controller, Get, Post, Req, Res } from "@nestjs/common";
import { Request, Response } from "express";
import { AuthService } from "../services/auth.service";
@Controller("api")
export class AuthController {
  constructor(private service: AuthService) {}
  @Post("register") register(@Body() body: Record<string, unknown>) {
    return this.service.register(body);
  }
  @Get("session") async session(@Req() req: Request) {
    const user = await this.service.current(req);
    return { authenticated: !!user, user };
  }
  @Post("login") login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.service.login(req, res);
  }
  @Post("logout") logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.service.logout(req, res);
  }
}
