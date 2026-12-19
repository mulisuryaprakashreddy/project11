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
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { MAX_FILE_BYTES } from '../../common/files.js';
import { AuthGuard, type Actor, type Upload } from '../../common/guards/auth.guard.js';
import { CreateExamDto, SavePaperDto } from './dto/exam.dto.js';
import { ExamsService } from './exams.service.js';

type Authed = { user: Actor };

@ApiTags('exams')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('exams')
export class ExamsController {
  constructor(private readonly service: ExamsService) {}

  @Get()
  @ApiOperation({ summary: 'The exams of the signed-in teacher (all exams for an admin)' })
  list(@Req() req: Authed) {
    return this.service.list(req.user);
  }

  @Post()
  @ApiOperation({ summary: 'Create an exam for a subject in one or more sections' })
  create(@Body() dto: CreateExamDto, @Req() req: Authed) {
    return this.service.create(dto, req.user);
  }

  @Get(':id')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'One exam with its paper in the fixed structure and the state of the paper job' })
  get(@Param('id') id: string, @Req() req: Authed) {
    return this.service.get(id, req.user);
  }

  @Delete(':id')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Delete a subject with its papers and all its student sheets and marks' })
  remove(@Param('id') id: string, @Req() req: Authed) {
    return this.service.remove(id, req.user);
  }

  @Post(':id/papers')
  @HttpCode(202)
  @ApiParam({ name: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload the question paper and the answer key; conversion runs in the background' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['questionPaper', 'answerKey'],
      properties: { questionPaper: { type: 'string', format: 'binary' }, answerKey: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileFieldsInterceptor(
      [{ name: 'questionPaper', maxCount: 1 }, { name: 'answerKey', maxCount: 1 }],
      { limits: { fileSize: MAX_FILE_BYTES, files: 2, fields: 0 } },
    ),
  )
  upload(
    @Param('id') id: string,
    @UploadedFiles() files: { questionPaper?: Upload[]; answerKey?: Upload[] },
    @Req() req: Authed,
  ) {
    return this.service.upload(id, req.user, files?.questionPaper?.[0], files?.answerKey?.[0]);
  }

  @Get(':id/pages/:doc/:page')
  @ApiParam({ name: 'id' })
  @ApiParam({ name: 'doc', enum: ['qp', 'key'] })
  @ApiParam({ name: 'page' })
  @ApiOperation({ summary: 'One page of the question paper or answer key as an image' })
  // The browser may keep the image, but only for the sign-in that fetched it: the next person who signs in
  // on the same computer sends another token and is asked for their own right to see the page.
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('Vary', 'Origin, Authorization')
  @Header('X-Content-Type-Options', 'nosniff')
  async page(@Param('id') id: string, @Param('doc') doc: string, @Param('page') page: string, @Req() req: Authed) {
    return new StreamableFile(await this.service.page(id, req.user, doc, page), { type: 'image/png' });
  }

  @Put(':id/paper')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Save the teacher\'s corrections to the paper' })
  savePaper(@Param('id') id: string, @Body() dto: SavePaperDto, @Req() req: Authed) {
    return this.service.savePaper(id, req.user, dto);
  }

  @Post(':id/paper/confirm')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Confirm the paper; student sheets can be added after this' })
  confirm(@Param('id') id: string, @Req() req: Authed) {
    return this.service.confirm(id, req.user);
  }

  @Post(':id/paper/reset')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Discard the paper so different files can be uploaded' })
  reset(@Param('id') id: string, @Req() req: Authed) {
    return this.service.reset(id, req.user);
  }

  @Get(':id/results')
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Marks of every evaluated student, by section and by question' })
  results(@Param('id') id: string, @Req() req: Authed) {
    return this.service.results(id, req.user);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Publish the results once every student is approved' })
  publish(@Param('id') id: string, @Req() req: Authed) {
    return this.service.publish(id, req.user);
  }
}
