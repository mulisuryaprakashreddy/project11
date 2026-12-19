import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AcademicKind } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
export class CreateAcademicUnitDto {
  @ApiProperty({ enum: AcademicKind })
  @IsEnum(AcademicKind)
  kind!: AcademicKind;
  @ApiPropertyOptional({
    description: 'Left out: the server builds a unique code from the name.',
  })
  @IsOptional()
  @IsString()
  @Length(2, 30)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  code?: string;
  // Trimmed before the length is checked, so "   " is empty. One character is a name: section "A", class "9".
  @ApiProperty({ minLength: 1, maxLength: 160 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 160, { message: 'Enter a name (at most 160 characters).' })
  name!: string;
  @ApiPropertyOptional({
    description:
      'Empty for a university. Optional for a campus or college (a university).',
  })
  @IsOptional()
  @IsString()
  parentId?: string;
  @ApiPropertyOptional({
    description: 'Classes only. Left out: the current active academic year.',
  })
  @IsOptional()
  @IsString()
  academicYearId?: string;
  @ApiPropertyOptional({
    minimum: 1,
    maximum: 30,
    description: 'Classes only. Left out: 1.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  semesterNumber?: number;
}
export class UpdateAcademicUnitDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 160 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 160, { message: 'Enter a name (at most 160 characters).' })
  name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}
export class CreateAcademicYearDto {
  @ApiProperty({ example: '2026-2027' })
  @IsString()
  @Length(4, 50)
  name!: string;
  @ApiProperty({ example: '2026-07-01' })
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string;
  @ApiProperty({ example: '2027-06-30' })
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endsOn!: string;
}
export class AssignAcademicSubjectDto {
  @ApiProperty() @IsString() subjectId!: string;
}
