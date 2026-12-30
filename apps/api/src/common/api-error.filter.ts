import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';

/** 统一错误响应：{statusCode, code, message, messageEn}。message 保留原文（前端按字典映射人话），
 *  code/messageEn 给英文界面与 API 调用方。 */
const CODE_BY_STATUS: Record<number, [string, string]> = {
  400: ['BAD_REQUEST', 'Bad request'],
  401: ['UNAUTHORIZED', 'Unauthorized'],
  403: ['FORBIDDEN', 'Forbidden'],
  404: ['NOT_FOUND', 'Not found'],
  409: ['CONFLICT', 'Conflict'],
  413: ['PAYLOAD_TOO_LARGE', 'Payload too large'],
  429: ['RATE_LIMITED', 'Too many requests'],
  500: ['INTERNAL_ERROR', 'Internal server error'],
  502: ['BAD_GATEWAY', 'Bad gateway'],
  503: ['SERVICE_UNAVAILABLE', 'Service unavailable'],
};

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status = exception instanceof HttpException
      ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : null;
    const body = (typeof raw === 'object' && raw ? raw : {}) as
      { message?: string | string[]; code?: string; remainingAttempts?: number; retryAfterSec?: number };
    const message = typeof raw === 'string' ? raw
      : body.message ?? CODE_BY_STATUS[status]?.[1] ?? 'Error';
    const [fallbackCode, messageEn] = CODE_BY_STATUS[status] ?? ['ERROR', 'Error'];
    // 业务错误码（如 EMAIL_CODE_COOLDOWN）优先于状态码兜底码；限流字段透传前端拼提示
    const code = body.code ?? fallbackCode;
    res.status(status).json({ statusCode: status, code, message, messageEn,
      ...(typeof body.remainingAttempts === 'number' ? { remainingAttempts: body.remainingAttempts } : {}),
      ...(typeof body.retryAfterSec === 'number' ? { retryAfterSec: body.retryAfterSec } : {}) });
  }
}
