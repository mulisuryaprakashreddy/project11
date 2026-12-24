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
exports.EvaluationController = void 0;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const auth_service_1 = require("../services/auth.service");
const evaluation_service_1 = require("../services/evaluation.service");
let EvaluationController = class EvaluationController {
    exams;
    constructor(exams) {
        this.exams = exams;
    }
    list() {
        return this.exams.history();
    }
    create(form, files) {
        return this.exams.create(form, files);
    }
    status(id) {
        return this.exams.status(id);
    }
    students(id) {
        return this.exams.roster(id);
    }
    save(id, edits) {
        return this.exams.save(id, edits);
    }
    suggest(id, rid, body) {
        return this.exams.suggest(id, rid, body);
    }
    remove(id) {
        return this.exams.remove(id);
    }
};
exports.EvaluationController = EvaluationController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileFieldsInterceptor)(["q", "k", "s"].map((name) => ({ name, maxCount: 1 })), {
        limits: {
            fileSize: 60 * 1024 * 1024,
            files: 3,
            fields: 24,
            fieldSize: 8192,
        },
    })),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.UploadedFiles)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(":id"),
    __param(0, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "status", null);
__decorate([
    (0, common_1.Get)(":id/students"),
    __param(0, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "students", null);
__decorate([
    (0, common_1.Put)(":id"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "save", null);
__decorate([
    (0, common_1.Post)(":id/suggest/:rid"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, common_1.Param)("rid")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "suggest", null);
__decorate([
    (0, common_1.Delete)(":id"),
    __param(0, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], EvaluationController.prototype, "remove", null);
exports.EvaluationController = EvaluationController = __decorate([
    (0, common_1.Controller)("api/jobs"),
    (0, common_1.UseGuards)(auth_service_1.TeacherGuard),
    __metadata("design:paramtypes", [evaluation_service_1.EvaluationService])
], EvaluationController);
