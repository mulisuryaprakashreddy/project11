import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';

const TEACHER_MAY = 'academics:teacherMay';
/** Marks the one changing route a teacher may call. Every other change needs an admin. */
export const TeacherMay = () => SetMetadata(TEACHER_MAY, true);

@Injectable()
export class AcademicsGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException();
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException();
    }
    if (!payload.sub) throw new UnauthorizedException();
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { role: true },
    });
    if (!user) throw new UnauthorizedException();
    if (req.method === 'GET' || user.role === 'ADMIN') return true;
    // The mark is on the handler, not on a path, so a new route is admin-only until someone decides otherwise.
    if (
      user.role === 'TEACHER' &&
      this.reflector.get<boolean>(TEACHER_MAY, context.getHandler())
    )
      return true;
    throw new ForbiddenException(
      'Only administrators can change academic structure.',
    );
  }
}
