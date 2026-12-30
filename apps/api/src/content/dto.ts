import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUrl, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const vis = ['public', 'private'] as const;

export class CreatePromptDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MinLength(1) @MaxLength(100000) content: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdatePromptDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(100000) content?: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}

/** Skill 整包文件（API 同步/导入带源码）：文本存内容，二进制 content 传 null 只记录 */
export class SkillFileDto {
  @IsString() @MinLength(1) @MaxLength(512) path: string;
  @IsOptional() @IsString() @MaxLength(600000) content?: string | null;
  @IsOptional() @IsInt() size?: number;
  @IsOptional() @IsString() @MaxLength(80) hash?: string;
  @IsOptional() @IsBoolean() binary?: boolean;
}

export class CreateSkillDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MinLength(1) @MaxLength(100000) content: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUrl({ require_protocol: true, require_tld: false }) @MaxLength(2048) sourceUrl?: string;
  @IsOptional() @IsUrl({ require_protocol: true, require_tld: false }) @MaxLength(2048) licenseUrl?: string;
  @IsOptional() @IsString() @MaxLength(64) importHash?: string;
  @IsOptional() @IsString() @MaxLength(40) importCommit?: string;
  @IsOptional() @IsString() @MaxLength(64) importPackageHash?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SkillFileDto) files?: SkillFileDto[];
  @IsOptional() @IsString() @MaxLength(32) version?: string;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdateSkillDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(100000) content?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUrl({ require_protocol: true, require_tld: false }) @MaxLength(2048) sourceUrl?: string;
  @IsOptional() @IsUrl({ require_protocol: true, require_tld: false }) @MaxLength(2048) licenseUrl?: string;
  @IsOptional() @IsString() @MaxLength(64) importHash?: string;
  @IsOptional() @IsString() @MaxLength(40) importCommit?: string;
  @IsOptional() @IsString() @MaxLength(64) importPackageHash?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SkillFileDto) files?: SkillFileDto[];
  @IsOptional() @IsString() @MaxLength(32) version?: string;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}

export class CreateNoteDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MinLength(1) @MaxLength(100000) content: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsISO8601() remindAt?: string;
  @IsOptional() @IsInt() categoryId?: number | null;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsISO8601() lastVerifiedAt?: string;
  @IsOptional() @IsString() @MaxLength(191) sourcePath?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdateNoteDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(100000) content?: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsISO8601() remindAt?: string;
  @IsOptional() @IsInt() categoryId?: number | null;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsISO8601() lastVerifiedAt?: string;
  @IsOptional() @IsString() @MaxLength(191) sourcePath?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}

/** 知识库分类（私有，owner 隔离） */
export class CreateNoteCategoryDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsOptional() @IsInt() parentId?: number | null;
}
export class UpdateNoteCategoryDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(128) name?: string;
  @IsOptional() @IsInt() parentId?: number | null;
  @IsOptional() @IsInt() sort?: number;
}

/** 知识库批量导入：sourcePath 必填作去重键；categoryPath 为分类路径（如 基础设施/家庭服务器），不存在自动建 */
export class ImportNoteEntryDto {
  @IsString() @MinLength(1) @MaxLength(191) sourcePath: string;
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MinLength(1) @MaxLength(100000) content: string;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
  @IsOptional() @IsString() @MaxLength(512) categoryPath?: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsISO8601() lastVerifiedAt?: string;
}
export class ImportNotesDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ImportNoteEntryDto) entries: ImportNoteEntryDto[];
  /** 幂等键（也可用 Idempotency-Key 头）：同键重复提交返回第一次结果 */
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}

/** API token 创建：scopes 勾选五类个人内容（notes/bookmarks/prompts/skills/todos × read/write）；
 * 不传默认仅 notes 读写（兼容旧行为）；服务器相关永远不在可选范围。 */
export class CreateApiTokenDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) scopes?: string[];
}


export const TODO_REMIND_BEFORE_MIN = [0, 10, 60, 1440] as const;
export class CreateTodoDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsISO8601() dueAt?: string | null;
  @IsOptional() @IsIn(TODO_REMIND_BEFORE_MIN as unknown as number[]) remindBeforeMin?: number | null;
  @IsOptional() @IsIn(['low', 'normal', 'high']) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdateTodoDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsISO8601() dueAt?: string | null;
  @IsOptional() @IsIn(TODO_REMIND_BEFORE_MIN as unknown as number[]) remindBeforeMin?: number | null;
  @IsOptional() @IsIn(['low', 'normal', 'high']) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}

export class ContentReorderEntry { @IsInt() id: number; @IsInt() sort: number; }
export class ContentReorderDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ContentReorderEntry) entries: ContentReorderEntry[];
}

/** 提示词/Skill/待办批量导入：按去重键 upsert（提示词 title、Skill name||title、待办 title），单次 ≤200 */
export class ImportPromptsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CreatePromptDto) entries: CreatePromptDto[];
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}
export class ImportSkillsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CreateSkillDto) entries: CreateSkillDto[];
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}
export class ImportTodosDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CreateTodoDto) entries: CreateTodoDto[];
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}

/** Skill 导入预览：粘贴全文 / 填链接（后端安全拉取）/ 上传 zip(base64) */
export class SkillImportPreviewDto {
  @IsIn(['paste', 'url', 'zip']) mode: 'paste' | 'url' | 'zip';
  @IsOptional() @IsString() @MaxLength(100000) text?: string;
  @IsOptional() @IsString() @MaxLength(2048) url?: string;
  @IsOptional() @IsString() @MaxLength(10_000_000) zipBase64?: string;
  @IsOptional() @IsString() @MaxLength(255) fileName?: string;
}
export class SkillApplyUpdateDto {
  @IsIn(['overwrite', 'save-as']) mode: 'overwrite' | 'save-as';
}
