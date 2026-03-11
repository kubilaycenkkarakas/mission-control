import { NextRequest, NextResponse } from 'next/server'
import { getDatabase, db_helpers } from '@/lib/db'
import { invokeAgentTurn, configuredOpenClawAgentId } from '@/lib/openclaw-native'
import { findSessionKeyForAgent } from '@/lib/sessions'
import { requireRole } from '@/lib/auth'
import { logger } from '@/lib/logger'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(request, 'operator')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const resolvedParams = await params
    const agentIdParam = resolvedParams.id
    const body = await request.json().catch(() => ({}))
    const customMessage = typeof body?.message === 'string' ? body.message.trim() : ''

    const db = getDatabase()
    const agent: any = isNaN(Number(agentIdParam))
      ? db.prepare('SELECT * FROM agents WHERE name = ?').get(agentIdParam)
      : db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(agentIdParam))

    if (!agent) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }

    const sessionKey = agent.session_key || findSessionKeyForAgent(agent.name)
    const openclawAgentId = configuredOpenClawAgentId(agent.name, agent?.config || null)
    const message = customMessage || `Wake up check-in for ${agent.name}. Please review assigned tasks and notifications.`

    await invokeAgentTurn({
      message,
      sessionKey,
      agentId: openclawAgentId,
      deliver: false,
      timeoutMs: 10000,
    })

    db_helpers.updateAgentStatus(agent.name, 'idle', 'Manual wake')

    return NextResponse.json({
      success: true,
      target: sessionKey || openclawAgentId,
    })
  } catch (error) {
    logger.error({ err: error }, 'POST /api/agents/[id]/wake error')
    return NextResponse.json({ error: 'Failed to wake agent' }, { status: 500 })
  }
}
