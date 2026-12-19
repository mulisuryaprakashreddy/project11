import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AcademicsService } from './academics.service.js';
import { AcademicsGuard, TeacherMay } from './academics.guard.js';
import {
  AssignAcademicSubjectDto,
  CreateAcademicUnitDto,
  CreateAcademicYearDto,
  UpdateAcademicUnitDto,
} from './academics.dto.js';
@ApiTags('academics')
@ApiBearerAuth()
@UseGuards(AcademicsGuard)
@Controller('academics')
export class AcademicsController {
  constructor(private readonly service: AcademicsService) {}
  @Get('units')
  @ApiOperation({ summary: 'List the academic hierarchy' })
  list() {
    return this.service.list();
  }
  // A teacher sets up their own classes, so this one change is open to teachers too.
  @Post('units')
  @TeacherMay()
  @ApiOperation({
    summary:
      'Add a unit (admin or teacher). The code, and for a class the year and semester, are filled in when left out',
  })
  @ApiBody({ type: CreateAcademicUnitDto })
  create(@Body() dto: CreateAcademicUnitDto) {
    return this.service.create(dto);
  }
  @Patch('units/:id')
  @ApiParam({ name: 'id' })
  @ApiBody({ type: UpdateAcademicUnitDto })
  update(@Param('id') id: string, @Body() dto: UpdateAcademicUnitDto) {
    return this.service.update(id, dto);
  }
  @Get('years') years() {
    return this.service.years();
  }
  @Post('years') @ApiBody({ type: CreateAcademicYearDto }) createYear(
    @Body() dto: CreateAcademicYearDto,
  ) {
    return this.service.createYear(dto);
  }
  @Post('units/:id/subjects')
  @ApiParam({ name: 'id' })
  @ApiBody({ type: AssignAcademicSubjectDto })
  assign(@Param('id') id: string, @Body() dto: AssignAcademicSubjectDto) {
    return this.service.assign(id, dto.subjectId);
  }
}
