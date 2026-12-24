import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import { TeacherGuard } from "../services/auth.service";
import { EvaluationService } from "../services/evaluation.service";
import { State } from "../models/evaluation";
@Controller("api/jobs")
@UseGuards(TeacherGuard)
export class EvaluationController {
  constructor(private exams: EvaluationService) {}
  @Get() list() {
    return this.exams.history();
  }
  @Post()
  @UseInterceptors(
    FileFieldsInterceptor(
      ["q", "k", "s"].map((name) => ({ name, maxCount: 1 })),
      {
        limits: {
          fileSize: 60 * 1024 * 1024,
          files: 3,
          fields: 24,
          fieldSize: 8192,
        },
      },
    ),
  )
  create(
    @Body() form: Record<string, string>,
    @UploadedFiles() files: Record<string, Express.Multer.File[]>,
  ) {
    return this.exams.create(form, files);
  }
  @Get(":id") status(@Param("id") id: string) {
    return this.exams.status(id);
  }
  @Get(":id/students") students(@Param("id") id: string) {
    return this.exams.roster(id);
  }
  @Put(":id") save(@Param("id") id: string, @Body() edits: State) {
    return this.exams.save(id, edits);
  }
  @Post(":id/suggest/:rid") suggest(
    @Param("id") id: string,
    @Param("rid") rid: string,
    @Body() body: object,
  ) {
    return this.exams.suggest(id, rid, body);
  }
  @Delete(":id") remove(@Param("id") id: string) {
    return this.exams.remove(id);
  }
}
