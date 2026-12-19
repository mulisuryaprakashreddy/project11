import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { randomBytes, scrypt as nodeScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ChangePasswordDto, LoginDto, RegisterDto } from './dto/auth.dto.js';

const scrypt = promisify(nodeScrypt);

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  private async hash(password: string) {
    const salt = randomBytes(16).toString('hex');
    const derived = (await scrypt(password, salt, 64)) as Buffer;
    return `${salt}:${derived.toString('hex')}`;
  }

  private async verify(password: string, stored: string) {
    const [salt, hash] = stored.split(':');
    if (!salt || !hash) return false;
    const derived = (await scrypt(password, salt, 64)) as Buffer;
    return timingSafeEqual(derived, Buffer.from(hash, 'hex'));
  }

  async register(dto: RegisterDto) {
    if (!this.prisma.isAvailable()) throw new ServiceUnavailableException('Database is not available. Configure DATABASE_URL and start PostgreSQL.');
    const exists = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (exists) throw new ConflictException('Email already registered');
    const role = dto.role ?? UserRole.TEACHER;
    const user = await this.prisma.user.create({ data: { email: dto.email.toLowerCase(), passwordHash: await this.hash(dto.password), role, ...(role === UserRole.ADMIN ? { admin: { create: { name: dto.name } } } : { teacher: { create: { name: dto.name } } }) }, select: { id: true, email: true, role: true } });
    return this.issue(user);
  }

  /** The first account can be created by anyone (setup). After that only an admin may create accounts. */
  async registerGuarded(dto: RegisterDto, authorization?: string) {
    if (!this.prisma.isAvailable()) throw new ServiceUnavailableException('Database is not available. Configure DATABASE_URL and start PostgreSQL.');
    if (await this.prisma.user.count()) {
      const token = authorization?.match(/^Bearer (.+)$/)?.[1];
      let sub: string | undefined;
      try {
        sub = token ? (await this.jwt.verifyAsync(token)).sub : undefined;
      } catch { /* treated as not signed in */ }
      const user = sub ? await this.prisma.user.findUnique({ where: { id: sub }, select: { role: true } }) : null;
      if (user?.role !== UserRole.ADMIN) throw new ForbiddenException('Only an administrator can create accounts.');
    }
    return this.register(dto);
  }

  async me(id: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: { id: true, email: true, role: true, teacher: { select: { name: true } }, admin: { select: { name: true } } },
    });
    return { id: user.id, email: user.email, role: user.role, name: user.teacher?.name ?? user.admin?.name ?? '' };
  }

  async login(dto: LoginDto) {
    if (!this.prisma.isAvailable()) throw new ServiceUnavailableException('Database is not available. Configure DATABASE_URL and start PostgreSQL.');
    const email = dto.email.toLowerCase();
    this.checkAttempts(email);
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true, role: true, passwordHash: true } });
    if (!user || !(await this.verify(dto.password, user.passwordHash))) {
      this.failed(email);
      throw new UnauthorizedException('Invalid email or password');
    }
    this.attempts.delete(email);
    return this.issue({ id: user.id, email: user.email, role: user.role });
  }

  // Guessing a password is slowed down: after 8 wrong tries for one email, sign-in for it pauses for 15 minutes.
  private readonly attempts = new Map<string, { count: number; until: number }>();
  private static readonly MAX_TRIES = 8;
  private static readonly WINDOW_MS = 15 * 60 * 1000;
  private checkAttempts(email: string) {
    const entry = this.attempts.get(email);
    if (!entry) return;
    if (Date.now() > entry.until) { this.attempts.delete(email); return; }
    if (entry.count >= AuthService.MAX_TRIES)
      throw new HttpException('Too many wrong passwords for this account. Wait 15 minutes and try again.', HttpStatus.TOO_MANY_REQUESTS);
  }
  private failed(email: string) {
    const entry = this.attempts.get(email);
    if (this.attempts.size > 10_000) this.attempts.clear(); // never grows without limit
    this.attempts.set(email, { count: (entry?.count ?? 0) + 1, until: Date.now() + AuthService.WINDOW_MS });
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    if (!(await this.verify(dto.currentPassword, user.passwordHash))) throw new BadRequestException('The current password is not correct.');
    if (dto.newPassword === dto.currentPassword) throw new BadRequestException('Choose a new password that differs from the current one.');
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.hash(dto.newPassword) } });
    return { changed: true };
  }

  private issue(user: { id: string; email: string; role: UserRole }) {
    return { accessToken: this.jwt.sign({ sub: user.id, email: user.email, role: user.role }), user };
  }
}
