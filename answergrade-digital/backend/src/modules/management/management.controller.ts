import {
  Body,
  Get,
  Post,
  Controller,
  Delete,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiParam, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import type { Actor } from '../../common/guards/auth.guard.js';
import { EditRecordDto, CreateTeacherDto } from './management.dto.js';
import { ManagementService } from './management.service.js';
@ApiTags('management')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('management')
export class ManagementController {
  constructor(private readonly service: ManagementService) {}
  @Get('my-teacher') myTeacher(@Req() req: { user: Actor }) {
    return this.service.myTeacher(req.user);
  }
  @Get('teachers') teachers(@Req() req: { user: Actor }) {
    return this.service.teachers(req.user);
  }
  @Post('teachers') @ApiBody({ type: CreateTeacherDto }) createTeacher(
    @Body() dto: CreateTeacherDto,
    @Req() req: { user: Actor },
  ) {
    return this.service.createTeacher(dto, req.user);
  }

  @Patch(':entity/:id')
  @ApiParam({
    name: 'entity',
    enum: [
      'teachers',
      'subjects',
      'exams',
      'questions',
      'answer-sheets',
      'academic-units',
      'academic-years',
    ],
  })
  @ApiParam({ name: 'id' })
  @ApiBody({ type: EditRecordDto })
  edit(
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Body() dto: EditRecordDto,
    @Req() req: { user: Actor },
  ) {
    return this.service.change(entity, id, req.user, dto);
  }
  @Delete(':entity/:id')
  @ApiParam({ name: 'entity' })
  @ApiParam({ name: 'id' })
  remove(
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Req() req: { user: Actor },
  ) {
    return this.service.change(entity, id, req.user);
  }
  @Delete('classes/:id/subjects/:subjectId')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'subjectId' })
  disconnect(
    @Param('id') id: string,
    @Param('subjectId') subjectId: string,
    @Req() req: { user: Actor },
  ) {
    return this.service.disconnect(id, subjectId, req.user);
  }
}
