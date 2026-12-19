import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { MAX_FILE_BYTES } from '../../common/files.js';
import { AuthGuard, type Actor, type Upload } from '../../common/guards/auth.guard.js';
import { AddStudentDto, AssignDto, MisreadDto, MoveDto, UpdateAnswerDto } from './sheets.dto.js';
import { SheetsService } from './sheets.service.js';

type Authed = { user: Actor };
const scans = () => FilesInterceptor('files', 30, { limits: { fileSize: MAX_FILE_BYTES, files: 30, fields: 2 } });
const scanBody = (required: string[]) => ({
  schema: {
    type: 'object',
    required,
    properties: {
      studentName: { type: 'string' },
      rollNumber: { type: 'string' },
      files: { type: 'array', items: { type: 'string', format: 'binary' }, description: 'One PDF, or page images in order' },
    },
  },
});

@ApiTags('students')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('exams/:examId/students')
export class StudentsController {
  constructor(private readonly service: SheetsService) {}

  @Get()
  @ApiParam({ name: 'examId' })
  @ApiOperation({ summary: 'Students of an exam with the state and marks of each sheet' })
  list(@Param('examId') examId: string, @Req() req: Authed) {
    return this.service.list(examId, req.user);
  }

  @Post()
  @HttpCode(202)
  @ApiParam({ name: 'examId' })
  @ApiConsumes('multipart/form-data')
  @ApiBody(scanBody(['studentName', 'rollNumber', 'files']))
  @ApiOperation({ summary: 'Add a student and their handwritten sheet; it is cleaned and split by question in the background' })
  @UseInterceptors(scans())
  add(@Param('examId') examId: string, @Body() dto: AddStudentDto, @UploadedFiles() files: Upload[] | undefined, @Req() req: Authed) {
    return this.service.add(examId, req.user, dto, files);
  }
}

@ApiTags('sheets')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('sheets')
export class SheetsController {
  constructor(private readonly service: SheetsService) {}

  @Get(':id')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'One student sheet in the fixed structure' })
  get(@Param('id') id: string, @Req() req: Authed) {
    return this.service.get(id, req.user);
  }

  @Get(':id/pages/:page')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'page' })
  @ApiOperation({ summary: 'One scanned page as an image' })
  // The browser may keep the image, but only for the sign-in that fetched it: the next person who signs in
  // on the same computer sends another token and is asked for their own right to see the page.
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('Vary', 'Origin, Authorization')
  @Header('X-Content-Type-Options', 'nosniff')
  async page(@Param('id') id: string, @Param('page') page: string, @Req() req: Authed) {
    return new StreamableFile(await this.service.page(id, req.user, page), { type: 'image/png' });
  }

  @Get(':id/split')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'A split sheet: for every question of the paper, the picture of the student\'s answer' })
  split(@Param('id') id: string, @Req() req: Authed) {
    return this.service.split(id, req.user);
  }

  @Get(':id/answers/:key')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'key', description: 'The question number the answer was cut out under, or "unnumbered"' })
  @ApiOperation({ summary: 'The handwriting of one answer as a picture (digital paper)' })
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('Vary', 'Origin, Authorization')
  @Header('X-Content-Type-Options', 'nosniff')
  async answerImage(@Param('id') id: string, @Param('key') key: string, @Req() req: Authed) {
    return new StreamableFile(await this.service.answerImage(id, req.user, key), { type: 'image/png' });
  }

  @Get(':id/cuts/:page')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'page' })
  @ApiOperation({ summary: 'One digital page with every answer outlined' })
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('Vary', 'Origin, Authorization')
  @Header('X-Content-Type-Options', 'nosniff')
  async cuts(@Param('id') id: string, @Param('page') page: string, @Req() req: Authed) {
    return new StreamableFile(await this.service.cuts(id, req.user, page), { type: 'image/png' });
  }

  @Post(':id/extract')
  @HttpCode(202)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Read the answers of a split sheet in the background: words by the handwriting reader, formulas by the formula reader' })
  extract(@Param('id') id: string, @Req() req: Authed) {
    return this.service.extract(id, req.user);
  }

  @Post(':id/retry')
  @HttpCode(202)
  @ApiParam({ name: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiBody(scanBody([]))
  @ApiOperation({ summary: 'Read a sheet again, optionally with a replacement scan' })
  @UseInterceptors(scans())
  retry(@Param('id') id: string, @UploadedFiles() files: Upload[] | undefined, @Req() req: Authed) {
    return this.service.retry(id, req.user, files);
  }

  @Delete(':id')
  @ApiParam({ name: 'id' })
  remove(@Param('id') id: string, @Req() req: Authed) {
    return this.service.remove(id, req.user);
  }

  @Post(':id/assign')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Place writing that matched no question, or ignore it' })
  assign(@Param('id') id: string, @Body() dto: AssignDto, @Req() req: Authed) {
    return this.service.assign(id, req.user, dto);
  }

  @Post(':id/move')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Move one piece of writing to another question, or back to the unmatched writing (only while the text is being checked)' })
  move(@Param('id') id: string, @Body() dto: MoveDto, @Req() req: Authed) {
    return this.service.move(id, req.user, dto);
  }

  @Post(':id/misread')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Reject the reading of one line; it is then marked from the handwriting' })
  misread(@Param('id') id: string, @Body() dto: MisreadDto, @Req() req: Authed) {
    return this.service.misread(id, req.user, dto);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Confirm what was read; objective answers are marked and the sheet moves to evaluation' })
  confirm(@Param('id') id: string, @Req() req: Authed) {
    return this.service.confirm(id, req.user);
  }

  @Post(':id/judge')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Mark the written answers that wait for a tick by meaning, with the local marking model' })
  judgeAgain(@Param('id') id: string, @Req() req: Authed) {
    return this.service.judgeAgain(id, req.user);
  }

  @Put(':id/answers/:questionId')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'questionId' })
  @ApiOperation({ summary: 'Tick a value point, type final marks, approve, or say which alternative was answered' })
  updateAnswer(@Param('id') id: string, @Param('questionId') questionId: string, @Body() dto: UpdateAnswerDto, @Req() req: Authed) {
    return this.service.updateAnswer(id, req.user, questionId, dto);
  }

  @Post(':id/approve-ready')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Approve every answer that needs nothing from the teacher' })
  approveReady(@Param('id') id: string, @Req() req: Authed) {
    return this.service.approveReady(id, req.user);
  }
}
