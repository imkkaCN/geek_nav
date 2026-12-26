import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
/** 注册：email 与 username 至少一个（无邮箱用户走 username）；service 层校验组合。 */
export class RegisterDto {
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(64)
  @Matches(/^[^\s@]+$/, { message: '用户名不能含空格或 @' }) username?: string;
  @IsString() @Length(8, 72) password: string;
  /** 确认密码：必填且须与 password 一致（service 校验，防输错锁死账号） */
  @IsString() @Length(8, 72) confirmPassword: string;
  @IsOptional() @IsString() @MaxLength(64) nickname?: string;
  // 带验证码注册时后端强制校验；不带则纯密码注册
  @IsOptional() @IsString() @MaxLength(16) emailCode?: string;
}
/**
 * 密码登录：account 可为邮箱或用户名（新）；email 字段保留兼容旧前端。
 * 两者至少一个，service 层校验；含 @ 按邮箱查，否则按 username 查
 * （也兼容把用户名填进 email 字段的旧客户端）。
 */
export class LoginDto {
  @IsOptional() @IsString() @MaxLength(191) account?: string;
  @IsOptional() @IsString() @MaxLength(191) email?: string;
  @IsString() @Length(1, 72) password: string;
}
export class SendCodeDto { @IsEmail() email: string; }
export class EmailLoginDto {
  @IsEmail() email: string;
  @IsString() @Matches(/^\d{6}$/, { message: '验证码为 6 位数字' }) code: string;
}
/** 忘记密码（本地登录）：邮箱验证码校验通过后重置密码，规则与注册一致 */
export class ResetPasswordDto {
  @IsEmail() email: string;
  @IsString() @Matches(/^\d{6}$/, { message: '验证码为 6 位数字' }) code: string;
  @IsString() @Length(8, 72) password: string;
  @IsString() @Length(8, 72) confirmPassword: string;
}
