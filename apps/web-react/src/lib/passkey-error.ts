export type PasskeyAction = 'login' | 'register' | 'bind'

const ACTION_LABEL: Record<PasskeyAction, string> = {
  login: '登录',
  register: '创建',
  bind: '绑定',
}

/**
 * 浏览器 WebAuthn 抛出的 DOMException 是英文原文（如已删除的 Passkey
 * 登录时 NotAllowedError: "The operation either timed out or was not
 * allowed..."），直接展示用户看不懂。统一翻成中文友好提示；
 * 只包装浏览器调用，后端 ApiError 的中文 message 不受影响。
 */
export function friendlyPasskeyErrorMessage(error: unknown, action: PasskeyAction): string {
  const label = ACTION_LABEL[action]
  const name = error instanceof Error ? error.name : ''
  const message = error instanceof Error ? error.message : String(error ?? '')
  const text = `${name} ${message}`

  if (
    name === 'NotAllowedError'
    || name === 'AbortError'
    || /not\s*allowed|timed?\s*out|timeout|cancel|abort/i.test(text)
  ) {
    return action === 'login'
      ? 'Passkey 登录已取消或超时，请重试，或用邮箱登录'
      : `Passkey ${label}已取消或超时，请重试`
  }
  if (name === 'InvalidStateError' || /invalid\s*state|already\s+(registered|bound|exists)/i.test(text)) {
    return action === 'login'
      ? 'Passkey 状态异常，请重试，或用邮箱登录'
      : '这台设备已绑定 Passkey，无需重复添加'
  }
  if (name === 'NotSupportedError' || /not\s*supported|unsupported/i.test(text)) {
    return action === 'login'
      ? '当前浏览器或设备不支持 Passkey，请用邮箱登录'
      : '当前浏览器或设备不支持 Passkey，请换用支持的浏览器或设备重试'
  }
  if (name === 'SecurityError' || /security|relying party|rp id|origin/i.test(text)) {
    return '当前域名或连接不安全，无法使用 Passkey，请确认使用 HTTPS 访问本站后重试'
  }
  if (name === 'ConstraintError' || /constraint/i.test(text)) {
    return `Passkey ${label}未满足设备要求，请重试${action === 'login' ? '，或用邮箱登录' : ''}`
  }
  return `Passkey ${label}失败，请重试${action === 'login' ? '，或用邮箱登录' : ''}`
}

/** 包装 startAuthentication/startRegistration：任何浏览器异常都不露英文原文 */
export async function withFriendlyPasskeyError<T>(
  action: PasskeyAction,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw new Error(friendlyPasskeyErrorMessage(error, action))
  }
}
