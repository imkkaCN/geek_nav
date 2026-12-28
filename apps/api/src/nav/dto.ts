import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUrl, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
/**
 * 链接 URL 只验格式、不探活：require_tld=false 放行 localhost / 内网主机名 / IP:端口
 * （如 http://localhost:8080/...），能不能访问是用户自己的事，导入与保存都不校验。
 */
export const NAV_URL_OPTS = { require_protocol: true, require_tld: false } as const;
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
  @IsUrl(NAV_URL_OPTS) @MaxLength(2048) url: string;
  /** 内网地址：空串=清除；非空须 http(s) URL（service 校验，允许 IP:端口） */
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) iconUrl?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class UpdateItemDto {
  @IsOptional() @IsInt() groupId?: number;
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsUrl(NAV_URL_OPTS) @MaxLength(2048) url?: string;
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) iconUrl?: string;
  @IsOptional() @IsIn(['public', 'private']) visibility?: 'public' | 'private';
}
export class CreateFolderDto {
  @IsInt() groupId: number;
  /** 父文件夹ID：不传/null=建在分组根层；传值=建子文件夹（可为空文件夹） */
  @IsOptional() @IsInt() parentId?: number | null;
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
  /** 移动文件夹：不传=不动；null=移到分组根层；数字=移到该文件夹下（防环/限深在 service） */
  @IsOptional() @IsInt() parentId?: number | null;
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

/**
 * 批量导入（书签 HTML / JSON 备份的导航部分）：前端分片调用（约 100 条/片）驱动进度条，
 * 一片一个请求、一个事务，代替逐条 POST items/folders。
 * 条目 url 只做字符串长度校验，格式在 service 逐条验（http/https/ftp、允许 localhost/内网，
 * 不探活）；一条坏链接只计 failed，不拖垮整片。超长标题/名称在 service 截断到列宽。
 */
export class ImportItemDto {
  @IsString() @MaxLength(1024) title: string;
  @IsString() @MaxLength(2048) url: string;
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(2048) description?: string | null;
  @IsOptional() @IsString() @MaxLength(2048) iconUrl?: string | null;
}
export class ImportFolderDto {
  @IsString() @MaxLength(512) name: string;
  @IsOptional() @IsString() @MaxLength(2048) icon?: string | null;
  @IsOptional() @IsString() @MaxLength(2048) description?: string | null;
  @IsArray() @ArrayMaxSize(10000) @IsString({ each: true }) itemUrls: string[];
  /** 子文件夹（多层嵌套，含空文件夹）；深度在 service 限 10 层 */
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ImportFolderDto)
  folders?: ImportFolderDto[];
}
export class ImportGroupDto {
  @IsString() @MaxLength(512) name: string;
  @IsOptional() @IsString() @MaxLength(2048) icon?: string | null;
  /** 同一分组分多片导入时，后续片传 false，避免分组重复计数（进度/结果统计） */
  @IsOptional() @IsBoolean() countGroup?: boolean;
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ImportItemDto) items: ImportItemDto[];
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ImportFolderDto) folders: ImportFolderDto[];
}
export class ImportNavDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ImportGroupDto) groups: ImportGroupDto[];
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}

/** 扁平书签批量导入（AI 工具）：group 分组名、folderPath 文件夹路径自动建；去重见 importNav */
export class ImportBookmarkEntryDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsString() @MaxLength(2048) url: string;
  @IsOptional() @IsString() @MaxLength(2048) lanUrl?: string;
  @IsOptional() @IsString() @MaxLength(512) description?: string;
  @IsOptional() @IsString() @MaxLength(512) iconUrl?: string;
  @IsOptional() @IsString() @MaxLength(128) group?: string;
  @IsOptional() @IsString() @MaxLength(512) folderPath?: string;
}
export class ImportBookmarksDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ImportBookmarkEntryDto) entries: ImportBookmarkEntryDto[];
  @IsOptional() @IsString() @MaxLength(191) batch_id?: string;
}
