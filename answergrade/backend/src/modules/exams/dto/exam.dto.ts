import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateExamDto {
  @ApiProperty({ type: [String], description: 'Section ids under one class (or the class id when it has no sections)' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  sectionIds!: string[];

  @ApiProperty({ example: 'General Science' })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  subjectName!: string;

  @ApiPropertyOptional({ example: 'SCI-10' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 40)
  subjectCode?: string;

  @ApiPropertyOptional({ example: 'Half-yearly examination 2026' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 160)
  examName?: string;

  @ApiProperty({ example: 30 })
  @IsNumber()
  @Min(1)
  @Max(1000)
  totalMarks!: number;

  @ApiPropertyOptional({ description: 'Only for an admin creating the exam for a teacher' })
  @IsOptional()
  @IsString()
  teacherId?: string;
}

export class SavePaperDto {
  @ApiProperty({ description: 'The whole paper in the fixed structure (docs/STRUCTURE.md)', type: Object })
  @IsObject()
  paper!: Record<string, unknown>;

  @ApiProperty({ description: 'Question id -> true once the teacher has checked it', type: Object })
  @IsObject()
  checked!: Record<string, boolean>;
}
