import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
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
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
}
export class UpdateNoteDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(100000) content?: string;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsISO8601() remindAt?: string;
  @IsOptional() @IsIn(vis) visibility?: 'public' | 'private';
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
  @IsArray() @ArrayMaxSize(500) @Type(() => ContentReorderEntry) entries: ContentReorderEntry[];
}
