import { HttpException, HttpStatus } from '@nestjs/common';

/** 带稳定错误码的异常：响应体 { code, message, statusCode }，前端按 code 分支、按 message 展示。 */
export function apiError(status: HttpStatus, code: string, message: string,
  extra?: { remainingAttempts?: number; retryAfterSec?: number }): HttpException {
  return new HttpException({ code, message, statusCode: status, ...extra }, status);
}
export const notConfigured = (code: string, message: string) =>
  apiError(HttpStatus.SERVICE_UNAVAILABLE, code, message);
