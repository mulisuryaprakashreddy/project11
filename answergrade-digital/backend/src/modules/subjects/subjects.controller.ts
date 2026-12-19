import { Body, Controller, ForbiddenException, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type Actor } from '../../common/guards/auth.guard.js';
import { CreateSubjectDto } from './dto/subject.dto.js';
import { SubjectsService } from './subjects.service.js';

@ApiTags('subjects')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('subjects')
export class SubjectsController {
  constructor(private readonly service: SubjectsService) {}

  @Get()
  @ApiOperation({ summary: 'The subject catalogue: all of it for an admin, a teacher\'s own and the connected subjects for a teacher' })
  list(@Req() req: { user: Actor }) {
    return this.service.list(req.user);
  }

  @Post()
  @ApiOperation({ summary: 'Add a subject to the catalogue (admin)' })
  create(@Body() body: CreateSubjectDto, @Req() req: { user: Actor }) {
    if (req.user.role !== 'ADMIN') throw new ForbiddenException('Only an administrator can add subjects to the catalogue.');
    return this.service.create(body);
  }
}
