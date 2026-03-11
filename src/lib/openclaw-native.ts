import { randomUUID } from 'node:crypto'
import { runOpenClaw } from './command'

export function parseGatewayJson(raw: string): any | null {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return null
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    return JSON.parse(trimmed.slice(start, end + 1))
  } catch {
    return null
  }
}

function hasAcceptedStatus(raw: string): boolean {
  return raw.includes('"status":"accepted"') || raw.includes('"status": "accepted"')
}

export function normalizeOpenClawAgentId(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
}

export function configuredOpenClawAgentId(agentName: string, configJson?: string | null): string {
  if (configJson) {
    try {
      const parsed = JSON.parse(configJson)
      if (typeof parsed?.openclawId === 'string' && parsed.openclawId.trim()) {
        return parsed.openclawId.trim()
      }
    } catch {
    }
  }
  return normalizeOpenClawAgentId(agentName)
}

function gatewayCliArgs(timeoutMs: number) {
  const args = [
    'gateway',
    'call',
    '',
    '--timeout',
    String(timeoutMs),
  ]
  const proxyUrl = process.env.MC_GATEWAY_URL || process.env.MISSION_CONTROL_GATEWAY_URL
  const proxyToken = process.env.MC_GATEWAY_TOKEN || process.env.MISSION_CONTROL_GATEWAY_TOKEN
  if (proxyUrl) {
    args.push('--url', proxyUrl)
    if (proxyToken) args.push('--token', proxyToken)
  }
  return args
}

export async function callGateway<T = any>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 10000
): Promise<T> {
  const args = gatewayCliArgs(timeoutMs)
  args[2] = method
  args.push('--params', JSON.stringify(params), '--json')
  const { stdout } = await runOpenClaw(args, { timeoutMs: timeoutMs + 2000 })

  const payload = parseGatewayJson(stdout)
  if (!payload) {
    throw new Error(`Gateway method ${method} returned no JSON payload`)
  }
  return payload as T
}

export async function invokeAgentTurn({
  message,
  sessionKey,
  agentId,
  deliver = false,
  timeoutMs = 10000,
  idempotencyKey,
}: {
  message: string
  sessionKey?: string | null
  agentId?: string | null
  deliver?: boolean
  timeoutMs?: number
  idempotencyKey?: string
}) {
  const params: Record<string, unknown> = {
    message,
    deliver,
    idempotencyKey: idempotencyKey || `mc-${Date.now()}-${randomUUID()}`,
  }

  if (sessionKey) params.sessionKey = sessionKey
  else if (agentId) params.agentId = agentId
  else throw new Error('invokeAgentTurn requires either sessionKey or agentId')

  try {
    return await callGateway('agent', params, timeoutMs)
  } catch (error: any) {
    const stdout = String(error?.stdout || '')
    if (hasAcceptedStatus(stdout)) {
      const payload = parseGatewayJson(stdout)
      if (payload) return payload
    }
    throw error
  }
}

export async function deleteGatewaySession(key: string, timeoutMs = 10000) {
  return callGateway('sessions.delete', { key }, timeoutMs)
}
