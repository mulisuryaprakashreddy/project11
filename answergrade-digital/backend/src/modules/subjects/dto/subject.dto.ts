import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
export class CreateSubjectDto { @ApiProperty({ example: 'Physics' }) @IsString() name!: string; @ApiPropertyOptional({ example: 'PHY-10' }) @IsOptional() @IsString() code?: string; }
