import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';

/** The signed-in user, loaded fresh on every request so a removed account stops working at once. */
export type Actor = {
  id: string;
  role: string;
  teacher: { id: string } | null;
};
export type Upload = { buffer: Buffer; size: number; mimetype: string; originalname?: string };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException();
    let sub: string;
    try {
      const payload = await this.jwt.verifyAsync(token);
      sub = payload.sub;
      if (!sub) throw new Error();
    } catch {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findUnique({
      where: { id: sub },
      select: { id: true, role: true, teacher: { select: { id: true } } },
    });
    if (!user) throw new UnauthorizedException();
    req.user = user;
    return true;
  }
}
