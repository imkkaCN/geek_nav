import { apiFetch, jsonBody } from './client'
export interface ServiceMonitor { id:number; name:string; iconUrl?:string|null; type:string; target:string; port:number|null; intervalSec:number; enabled:boolean; isPublic?:boolean; groupName?:string|null; sortOrder?:number; lastStatus:string|null; lastLatencyMs:number|null; lastMessage:string|null; lastCheckedAt:string|null; sslExpiresAt:string|null; sslDaysLeft?:number|null; recentChecks?:Array<{ts:string;status:string;latencyMs:number|null}> }
/** 通知渠道适用范围：服务器告警 / 服务告警 / 两者（无单项绑定时的全局分流） */
export type NotifyScope = 'server' | 'service' | 'both'
export type NotifyChannelType = 'bark' | 'telegram' | 'webhook' | 'email'
export interface NotifyChannel { id:number; name:string; type:NotifyChannelType|string; url:string; enabled:boolean; scope:NotifyScope; hasSecret?:boolean }
export interface AlertConfig { cpuThreshold:number; memThreshold:number; diskThreshold:number; offlineAlert:boolean; serviceDownAlert:boolean; sslExpiryDays:number; serverGlobalEnabled:boolean; serviceGlobalEnabled:boolean }
/** 单项告警绑定：服务器/服务/容器各自选通道+规则；规则 null = 回落全局 */
export type AlertTargetType = 'server' | 'service' | 'docker'
export interface AlertBinding {
  id:number; targetType:AlertTargetType; targetKey:string; targetName:string|null
  serverId:number|null; serviceId:number|null; channelIds:number[]; enabled:boolean
  cpuThreshold:number|null; memThreshold:number|null; diskThreshold:number|null
  offlineAlert:boolean|null; serviceDownAlert:boolean|null; sslExpiryDays:number|null
  containerStoppedAlert:boolean|null; containerUnhealthyAlert:boolean|null
}
export interface UpsertBindingInput {
  targetType:AlertTargetType; targetKey:string; targetName?:string; channelIds:number[]; enabled?:boolean
  cpuThreshold?:number|null; memThreshold?:number|null; diskThreshold?:number|null
  offlineAlert?:boolean|null; serviceDownAlert?:boolean|null; sslExpiryDays?:number|null
  containerStoppedAlert?:boolean|null; containerUnhealthyAlert?:boolean|null
}
const crud = <T,>(base:string, key:string) => ({
  list: async () => (await apiFetch<Record<string,T[]>>(base))[key] || [],
  create: (b:Record<string,unknown>) => apiFetch<T>(base,{method:'POST',...jsonBody(b)}),
  update: (id:number,b:Record<string,unknown>) => apiFetch<T>(`${base}/${id}`,{method:'PATCH',...jsonBody(b)}),
  remove: (id:number) => apiFetch<{ok:true}>(`${base}/${id}`,{method:'DELETE'}),
})
export const nezhaApi = {
  services: { ...crud<ServiceMonitor>('/nezha/services','services'), check:(id:number)=>apiFetch<ServiceMonitor>(`/nezha/services/${id}/check`,{method:'POST'}) },
  channels: {
    ...crud<NotifyChannel>('/nezha/channels','channels'),
    /** 含 emailConfigured：服务端未配置 Resend 时邮件通道不可发，前端明确提示 */
    listWithMeta: async () => {
      const r = await apiFetch<{ channels:NotifyChannel[]; emailConfigured?:boolean }>('/nezha/channels')
      return { channels: r.channels || [], emailConfigured: r.emailConfigured === true }
    },
    test:(id:number)=>apiFetch<{ok:boolean;message?:string}>(`/nezha/channels/${id}/test`,{method:'POST'}),
  },
  bindings: {
    list: async () => (await apiFetch<{ bindings:AlertBinding[] }>('/nezha/bindings')).bindings || [],
    upsert: (b:UpsertBindingInput) => apiFetch<AlertBinding>('/nezha/bindings',{method:'PUT',...jsonBody(b as unknown as Record<string,unknown>)}),
    remove: (id:number) => apiFetch<{ok:true}>(`/nezha/bindings/${id}`,{method:'DELETE'}),
  },
  statusSlug: async () => (await apiFetch<{ slug:string }>('/nezha/status-slug')).slug,
  alertConfig: () => apiFetch<AlertConfig>('/nezha/alert-config'),
  /** 部分更新：服务器区/服务区各自只提交本区字段，避免互相覆盖 */
  saveAlertConfig: (b:Partial<AlertConfig>) => apiFetch<AlertConfig>('/nezha/alert-config',{method:'PUT',...jsonBody(b as Record<string,unknown>)}),
}
