import { NextRequest, NextResponse } from 'next/server'
import { getDatabase, db_helpers } from '@/lib/db'
import { invokeAgentTurn, configuredOpenClawAgentId } from '@/lib/openclaw-native'
import { findSessionKeyForAgent } from '@/lib/sessions'
import { requireRole } from '@/lib/auth'
import { mutationLimiter } from '@/lib/rate-limit'
import { logger } from '@/lib/logger'

export async function POST(request: NextRequest) {
  const auth = requireRole(request, 'operator')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const rateCheck = mutationLimiter(request)
  if (rateCheck) return rateCheck

  try {
    const body = await request.json().catch(() => ({}))
    const from = typeof body.from === 'string' && body.from.trim() ? body.from.trim() : 'system'
    const to = typeof body.to === 'string' ? body.to.trim() : ''
    const message = typeof body.message === 'string'
      ? body.message.trim()
      : typeof body.content === 'string'
        ? body.content.trim()
        : ''

    if (!to || !message) {
      return NextResponse.json({ error: '"to" and "message" are required' }, { status: 400 })
    }

    const db = getDatabase()
    const agent = db.prepare('SELECT * FROM agents WHERE lower(name) = lower(?)').get(to) as any
    if (!agent) {
      return NextResponse.json({ error: 'Recipient agent not found' }, { status: 404 })
    }

    const sessionKey = agent.session_key || findSessionKeyForAgent(to)
    const agentId = configuredOpenClawAgentId(to, agent?.config || null)

    await invokeAgentTurn({
      message: `Message from ${from}: ${message}`,
      sessionKey,
      agentId,
      deliver: false,
      timeoutMs: 10000,
    })

    db_helpers.createNotification(
      to,
      'message',
      'Direct Message',
      `${from}: ${message.substring(0, 200)}${message.length > 200 ? '...' : ''}`,
      'agent',
      agent.id
    )

    db_helpers.logActivity(
      'agent_message',
      'agent',
      agent.id,
      from,
      `Sent message to ${to}`,
      { to, session_key: sessionKey || null, agent_id: agentId }
    )

    return NextResponse.json({ success: true, target: sessionKey || agentId })
  } catch (error) {
    logger.error({ err: error }, 'POST /api/agents/message error')
    return NextResponse.json({ error: 'Failed to send message' }, { status: 500 })
  }
}
