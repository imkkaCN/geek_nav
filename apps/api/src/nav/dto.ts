import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
export class CreateGroupDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsOptional() @IsString() @MaxLength(512) icon?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class UpdateGroupDto {
  @IsOptional() @IsString() @MaxLength(128) name?: string;
  @IsOptional() @IsString() @MaxLength(512) icon?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class CreateItemDto {
  @IsInt() groupId: number;
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsUrl({ require_protocol: true }) @MaxLength(2048) url: string;
  /** 内网地址：空串=清除；非空须 http(s) URL（service 校验，允许 IP:端口） */
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) iconUrl?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class UpdateItemDto {
  @IsOptional() @IsInt() groupId?: number;
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) url?: string;
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) iconUrl?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class CreateFolderDto {
  @IsInt() groupId: number;
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) icon?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class UpdateFolderDto {
  @IsOptional() @IsString() @MaxLength(128) name?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) icon?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class ReorderEntry { @IsInt() id: number; @IsInt() sort: number; }
export class ReorderDto {
  @IsArray() @ArrayMaxSize(500) @Type(() => ReorderEntry) entries: ReorderEntry[];
}
export class FolderAddItemDto { @IsInt() itemId: number; }
/** 状态点探测：只探测带 lanUrl 的条目（内网服务），mode 决定探 lanUrl 还是 url */
export class ItemStatusDto {
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) ids: number[];
  @IsOptional() @IsIn(['lan', 'wan']) mode?: 'lan' | 'wan';
}
