import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth'
import { deleteGatewaySession } from '@/lib/openclaw-native'
import { db_helpers } from '@/lib/db'
import { mutationLimiter } from '@/lib/rate-limit'
import { logger } from '@/lib/logger'

const SESSION_ID_RE = /^[a-zA-Z0-9:._-]+$/

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(request, 'operator')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const rateCheck = mutationLimiter(request)
  if (rateCheck) return rateCheck

  try {
    const { id } = await params
    const { action } = await request.json()

    if (!SESSION_ID_RE.test(id)) {
      return NextResponse.json({ error: 'Invalid session ID format' }, { status: 400 })
    }

    if (!['monitor', 'pause', 'terminate'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action. Must be: monitor, pause, terminate' }, { status: 400 })
    }

    if (action !== 'terminate') {
      return NextResponse.json(
        {
          error: 'Session monitor/pause is not supported in OpenClaw-native mode. Use the OpenClaw Control UI for live session inspection.',
          supported: false,
          action,
        },
        { status: 501 }
      )
    }

    const result = await deleteGatewaySession(id, 10000)

    db_helpers.logActivity(
      'session_control',
      'session',
      0,
      auth.user.username,
      `Session terminate: ${id}`,
      { session_key: id, action }
    )

    return NextResponse.json({
      success: true,
      action,
      session: id,
      result,
    })
  } catch (error: any) {
    logger.error({ err: error }, 'Session control error')
    return NextResponse.json(
      { error: error.message || 'Session control failed' },
      { status: 500 }
    )
  }
}
