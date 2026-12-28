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

export class CreateSkillDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MinLength(1) @MaxLength(100000) content: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUrl({ require_protocol: true, require_tld: false }) @MaxLength(2048) sourceUrl?: string;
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
}

/** API token 创建：scope 固定 notes:read,notes:write，不接受自定义 */
export class CreateApiTokenDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
}

export class CreateTodoDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsISO8601() dueAt?: string;
  @IsOptional() @IsIn(['low', 'normal', 'high']) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdateTodoDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsISO8601() dueAt?: string;
  @IsOptional() @IsIn(['low', 'normal', 'high']) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}

export class ContentReorderEntry { @IsInt() id: number; @IsInt() sort: number; }
export class ContentReorderDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ContentReorderEntry) entries: ContentReorderEntry[];
}
