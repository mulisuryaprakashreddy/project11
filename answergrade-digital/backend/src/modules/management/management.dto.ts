import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  IsNumber,
  Min,
  IsDateString,
  Matches,
} from 'class-validator';
export class EditRecordDto {
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 160)
  name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 30) code?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  questionNumber?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 20000)
  questionText?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  maximumMarks?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(0, 160)
  section?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 160)
  studentName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 60)
  rollNumber?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endsOn?: string;
}

import { OmitType } from '@nestjs/swagger';
import { RegisterDto } from '../auth/dto/auth.dto.js';
export class CreateTeacherDto extends OmitType(RegisterDto, [
  'role',
] as const) {}
