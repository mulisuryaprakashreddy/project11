import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UserRole } from '@prisma/client';

export class LoginDto {
  @ApiProperty({ example: 'teacher@example.com' })
  @IsEmail()
  email!: string;

  // No length rule here: a wrong password of any length gets the same 401 as every other wrong password,
  // so the sign-in screen never tells a stranger what a valid password looks like.
  @ApiProperty({ example: 'ChangeMe123!' })
  @IsString()
  password!: string;
}

export class RegisterDto {
  @ApiProperty({ example: 'teacher@example.com' })
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  @ApiProperty({ example: 'Priya Sharma' })
  @IsString()
  @MinLength(1, { message: 'Enter the name.' })
  @MaxLength(160, { message: 'The name can have at most 160 characters.' })
  name!: string;

  @ApiProperty({ example: 'ChangeMe123!' })
  @IsString()
  @MinLength(8, { message: 'The password must have at least 8 characters.' })
  @MaxLength(200, { message: 'The password can have at most 200 characters.' })
  password!: string;

  @ApiProperty({ enum: UserRole, required: false, default: UserRole.TEACHER })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(8)
  currentPassword!: string;

  @ApiProperty({ minLength: 10 })
  @IsString()
  @MinLength(10, { message: 'The new password must have at least 10 characters.' })
  @MaxLength(200, { message: 'The new password can have at most 200 characters.' })
  newPassword!: string;
}
