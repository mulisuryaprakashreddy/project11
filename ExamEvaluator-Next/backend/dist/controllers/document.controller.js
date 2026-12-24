"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DocumentController = void 0;
const common_1 = require("@nestjs/common");
const node_fs_1 = require("node:fs");
const auth_service_1 = require("../services/auth.service");
const evaluation_service_1 = require("../services/evaluation.service");
let DocumentController = class DocumentController {
    exams;
    constructor(exams) {
        this.exams = exams;
    }
    async send(res, id, op, params = {}, filename) {
        const output = await this.exams.document(id, op, params);
        if (filename)
            res.attachment(filename);
        else
            res.type("image/png");
        if (output.file) {
            if (op === "zip")
                res.once("close", () => (0, node_fs_1.unlink)(output.file, () => { }));
            res.sendFile(output.file);
        }
        else
            res.send(Buffer.from(output.bytes, "base64"));
    }
    page(res, id, role, page, original) {
        return this.send(res, id, "page", {
            role,
            page,
            original: ["true", "1"].includes(original),
        });
    }
    crop(res, id, role, page, q) {
        return this.send(res, id, "crop", {
            role,
            page,
            rect: String(q.rect || ""),
            full: ["true", "1"].includes(q.full),
            rid: q.rid || "",
        });
    }
    marks(res, id) {
        return this.send(res, id, "marks", {}, "marks.csv");
    }
    roster(res, id) {
        return this.send(res, id, "class", {}, "class-marks.csv");
    }
    archive(res, id) {
        return this.send(res, id, "zip", {}, "screenshots.zip");
    }
};
exports.DocumentController = DocumentController;
__decorate([
    (0, common_1.Get)("page/:role/:page"),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Param)("id")),
    __param(2, (0, common_1.Param)("role")),
    __param(3, (0, common_1.Param)("page", common_1.ParseIntPipe)),
    __param(4, (0, common_1.Query)("original")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, Number, String]),
    __metadata("design:returntype", void 0)
], DocumentController.prototype, "page", null);
__decorate([
    (0, common_1.Get)("crop/:role/:page"),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Param)("id")),
    __param(2, (0, common_1.Param)("role")),
    __param(3, (0, common_1.Param)("page", common_1.ParseIntPipe)),
    __param(4, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, Number, Object]),
    __metadata("design:returntype", void 0)
], DocumentController.prototype, "crop", null);
__decorate([
    (0, common_1.Get)("marks.csv"),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DocumentController.prototype, "marks", null);
__decorate([
    (0, common_1.Get)("class.csv"),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DocumentController.prototype, "roster", null);
__decorate([
    (0, common_1.Get)("screenshots.zip"),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DocumentController.prototype, "archive", null);
exports.DocumentController = DocumentController = __decorate([
    (0, common_1.Controller)("api/jobs/:id"),
    (0, common_1.UseGuards)(auth_service_1.TeacherGuard),
    __metadata("design:paramtypes", [evaluation_service_1.EvaluationService])
], DocumentController);
