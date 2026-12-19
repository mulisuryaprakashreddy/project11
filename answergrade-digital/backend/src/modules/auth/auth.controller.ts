import { Body, Controller, Get, Headers, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type Actor } from '../../common/guards/auth.guard.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto, LoginDto, RegisterDto } from './dto/auth.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in as an admin or a teacher' })
  login(@Body() dto: LoginDto) {
    return this.service.login(dto);
  }

  @Post('register')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create an account: open only while no account exists, afterwards admins only' })
  register(@Body() dto: RegisterDto, @Headers('authorization') authorization?: string) {
    return this.service.registerGuarded(dto, authorization);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'The signed-in account' })
  me(@Req() req: { user: Actor }) {
    return this.service.me(req.user.id);
  }

  @Post('password')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Change your own password' })
  changePassword(@Body() dto: ChangePasswordDto, @Req() req: { user: Actor }) {
    return this.service.changePassword(req.user.id, dto);
  }
}
