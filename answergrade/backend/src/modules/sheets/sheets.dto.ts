import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class AddStudentDto {
  @ApiProperty({ example: 'Ananya Gupta' })
  @Transform(trim)
  @IsString()
  @Length(1, 160)
  studentName!: string;

  @ApiProperty({ example: '012', description: 'Kept as text so leading zeros survive' })
  @Transform(trim)
  @IsString()
  @Length(1, 60)
  rollNumber!: string;
}

export class AssignDto {
  @ApiProperty({ description: 'Position in sheet.unassigned' })
  @IsInt()
  @Min(0)
  index!: number;

  @ApiProperty({ nullable: true, description: 'The question it belongs to; null = not an answer, ignore it' })
  @ValidateIf((o: AssignDto) => o.questionId !== null)
  @IsString()
  questionId!: string | null;
}

export class MisreadDto {
  @ApiProperty()
  @IsString()
  questionId!: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  blockIndex!: number;
}

export class TickDto {
  @ApiProperty({ description: 'Position of the value point' })
  @IsInt()
  @Min(0)
  index!: number;

  @ApiProperty({ description: 'true = given, false = not given' })
  @IsBoolean()
  value!: boolean;
}

export class UpdateAnswerDto {
  @ApiPropertyOptional({ type: TickDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TickDto)
  tick?: TickDto;

  @ApiPropertyOptional({ nullable: true, description: 'Final marks typed by the teacher; null clears them' })
  @IsOptional()
  @ValidateIf((o: UpdateAnswerDto) => o.final !== null)
  @IsNumber()
  @Min(0)
  final?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  approved?: boolean;

  @ApiPropertyOptional({ enum: [0, 1], description: '0 = the main question, 1 = the OR question' })
  @IsOptional()
  @IsIn([0, 1])
  alt?: 0 | 1;
}

/** Moves one piece of writing to where it belongs. Its text and its place on the page are never changed. */
export class MoveDto {
  @ApiProperty({ type: String, nullable: true, description: 'The question the writing is filed under now; null = it is in sheet.unassigned' })
  @ValidateIf((o: MoveDto) => o.questionId !== null)
  @IsString()
  questionId!: string | null;

  @ApiPropertyOptional({ description: 'Position of the block in that answer. Needed when questionId is given' })
  @ValidateIf((o: MoveDto) => o.questionId !== null)
  @IsInt()
  @Min(0)
  blockIndex?: number;

  @ApiPropertyOptional({ description: 'Position in sheet.unassigned; its first block is moved. Needed when questionId is null' })
  @ValidateIf((o: MoveDto) => o.questionId === null)
  @IsInt()
  @Min(0)
  index?: number;

  @ApiProperty({ type: String, nullable: true, description: 'The question it belongs to; null = put it back with the unmatched writing' })
  @ValidateIf((o: MoveDto) => o.toQuestionId !== null)
  @IsString()
  toQuestionId!: string | null;
}
