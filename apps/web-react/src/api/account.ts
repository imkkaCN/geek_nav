import { apiFetch, jsonBody, ApiError } from './client'
import { withFriendlyPasskeyError } from '@/lib/passkey-error'

/**
 * 原生账户中心：UI 在 nav，数据经后端 /auth/account/* 白名单代理
 * Logto Account API（token 只存服务端 Redis，浏览器不接触）。
 * 敏感操作（改密码/换邮箱/解绑/删 Passkey 等）IdP 要求近期登录，
 * 被拒时错误码 verification_record.permission_denied；
 * 无 token（旧会话）为 OIDC_RELOGIN_REQUIRED。两者都提示重新登录。
 */
export const isReloginError = (e: unknown): boolean =>
  e instanceof ApiError
  && (e.code === 'OIDC_RELOGIN_REQUIRED' || e.code === 'verification_record.permission_denied')

export interface AccountIdentity {
  userId: string
  details?: { name?: string; email?: string; avatar?: string; [k: string]: unknown }
}
export interface AccountProfile {
  id: string
  username?: string | null
  primaryEmail?: string | null
  primaryPhone?: string | null
  name?: string | null
  avatar?: string | null
  hasPassword?: boolean
  identities?: Record<string, AccountIdentity>
  customData?: { bio?: string | null; [k: string]: unknown } | null
}
export interface MfaVerification {
  id: string
  type: string
  name?: string
  agent?: string
  createdAt: string
  lastUsedAt?: string
}
export interface SocialConnector {
  id: string
  target: string
  name?: string | Record<string, string>
  logo?: string
  logoDark?: string
}

/** 认证是否在 IdP 敏感操作窗口内（10 分钟）；不新鲜先 step-up 再绑 */
export function fetchAuthFreshness(): Promise<{ fresh: boolean; authAgeSec: number | null }> {
  return apiFetch('/auth/account/freshness')
}
export function fetchAccountProfile(): Promise<AccountProfile> {
  return apiFetch('/auth/account')
}
export function updateAccountProfile(patch: { name?: string | null; avatar?: string | null; customData?: { bio?: string | null } }): Promise<AccountProfile> {
  return apiFetch('/auth/account', { method: 'PATCH', ...jsonBody(patch) })
}
export async function changeAccountPassword(password: string): Promise<void> {
  await apiFetch('/auth/account/password', { method: 'POST', ...jsonBody({ password }) })
}

/** 换绑邮箱：发码到新邮箱 → 验码拿 verificationRecordId → 提交 primary-email */
export function sendEmailCode(email: string): Promise<{ verificationRecordId: string; expiresAt: string }> {
  return apiFetch('/auth/account/verifications/verification-code', {
    method: 'POST', ...jsonBody({ identifier: { type: 'email', value: email } }),
  })
}
export function verifyEmailCode(email: string, verificationId: string, code: string):
  Promise<{ verificationRecordId: string }> {
  return apiFetch('/auth/account/verifications/verification-code/verify', {
    method: 'POST', ...jsonBody({ identifier: { type: 'email', value: email }, verificationId, code }),
  })
}
export async function updatePrimaryEmail(email: string, newIdentifierVerificationRecordId: string): Promise<void> {
  await apiFetch('/auth/account/primary-email', {
    method: 'POST', ...jsonBody({ email, newIdentifierVerificationRecordId }),
  })
}

export function fetchMfaVerifications(): Promise<MfaVerification[]> {
  return apiFetch('/auth/account/mfa-verifications')
}
export async function deleteMfaVerification(id: string): Promise<void> {
  await apiFetch(`/auth/account/mfa-verifications/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** 添加 Passkey：注册选项 → 浏览器 WebAuthn → 验签 → 绑定为 MFA */
export async function addPasskey(name?: string): Promise<void> {
  const { verificationRecordId, registrationOptions } = await apiFetch<{
    verificationRecordId: string
    registrationOptions: { rp?: { id?: string }; [k: string]: unknown }
  }>('/auth/account/verifications/web-authn/registration', { method: 'POST', ...jsonBody({}) })
  const rpId = registrationOptions.rp?.id
  if (rpId && window.location.hostname !== rpId && !window.location.hostname.endsWith(`.${rpId}`)) {
    throw new Error(`Passkey 域名（${rpId}）与本站域名不一致，浏览器会拒绝创建，需在认证服务侧把 RP ID 设为共同父域名`)
  }
  const { startRegistration } = await import('@simplewebauthn/browser')
  const credential = await withFriendlyPasskeyError('bind', () => startRegistration({
    optionsJSON: registrationOptions as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'],
  }))
  const verified = await apiFetch<{ verificationRecordId: string }>(
    '/auth/account/verifications/web-authn/registration/verify', {
      method: 'POST',
      ...jsonBody({ verificationRecordId, payload: { ...credential, type: 'WebAuthn' } }),
    })
  await apiFetch('/auth/account/mfa-verifications', {
    method: 'POST',
    ...jsonBody({
      type: 'WebAuthn',
      newIdentifierVerificationRecordId: verified.verificationRecordId,
      ...(name ? { name } : {}),
    }),
  })
}

export async function fetchSocialConnectors(): Promise<SocialConnector[]> {
  const exp = await apiFetch<{ socialConnectors?: SocialConnector[] }>('/auth/account/sign-in-exp')
  return (exp.socialConnectors ?? []).filter((c) => c.target === 'google' || c.target === 'github' || c.target === 'github-account')
}

/** 社交绑定：发起验证拿授权链接，跳第三方授权后回 /profile 处理（见 AccountCenter 回调） */
export function startSocialLink(connectorId: string, state: string, redirectUri: string):
  Promise<{ verificationRecordId: string; authorizationUri: string; expiresAt: string }> {
  return apiFetch('/auth/account/verifications/social', {
    method: 'POST', ...jsonBody({ connectorId, state, redirectUri }),
  })
}
export function verifySocialLink(verificationRecordId: string, connectorData: Record<string, string>):
  Promise<{ verificationRecordId: string }> {
  return apiFetch('/auth/account/verifications/social/verify', {
    method: 'POST', ...jsonBody({ verificationRecordId, connectorData }),
  })
}
export async function linkIdentity(newIdentifierVerificationRecordId: string): Promise<void> {
  await apiFetch('/auth/account/identities', {
    method: 'POST', ...jsonBody({ newIdentifierVerificationRecordId }),
  })
}
export async function unlinkIdentity(target: string): Promise<void> {
  await apiFetch(`/auth/account/identities/${encodeURIComponent(target)}`, { method: 'DELETE' })
}
