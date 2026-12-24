import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  UseGuards,
  ParseIntPipe,
} from "@nestjs/common";
import { Response } from "express";
import { unlink } from "node:fs";
import { TeacherGuard } from "../services/auth.service";
import { EvaluationService } from "../services/evaluation.service";
@Controller("api/jobs/:id")
@UseGuards(TeacherGuard)
export class DocumentController {
  constructor(private exams: EvaluationService) {}
  private async send(
    res: Response,
    id: string,
    op: string,
    params: object = {},
    filename?: string,
  ) {
    const output = await this.exams.document(id, op, params);
    if (filename) res.attachment(filename);
    else res.type("image/png");
    if (output.file) {
      if (op === "zip") res.once("close", () => unlink(output.file, () => {}));
      res.sendFile(output.file);
    } else res.send(Buffer.from(output.bytes, "base64"));
  }
  @Get("page/:role/:page") page(
    @Res() res: Response,
    @Param("id") id: string,
    @Param("role") role: string,
    @Param("page", ParseIntPipe) page: number,
    @Query("original") original: string,
  ) {
    return this.send(res, id, "page", {
      role,
      page,
      original: ["true", "1"].includes(original),
    });
  }
  @Get("crop/:role/:page") crop(
    @Res() res: Response,
    @Param("id") id: string,
    @Param("role") role: string,
    @Param("page", ParseIntPipe) page: number,
    @Query() q: Record<string, string>,
  ) {
    return this.send(res, id, "crop", {
      role,
      page,
      rect: String(q.rect || ""),
      full: ["true", "1"].includes(q.full),
      rid: q.rid || "",
    });
  }
  @Get("marks.csv") marks(@Res() res: Response, @Param("id") id: string) {
    return this.send(res, id, "marks", {}, "marks.csv");
  }
  @Get("class.csv") roster(@Res() res: Response, @Param("id") id: string) {
    return this.send(res, id, "class", {}, "class-marks.csv");
  }
  @Get("screenshots.zip") archive(
    @Res() res: Response,
    @Param("id") id: string,
  ) {
    return this.send(res, id, "zip", {}, "screenshots.zip");
  }
}
