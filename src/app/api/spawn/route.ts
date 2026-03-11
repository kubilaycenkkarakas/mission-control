import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth'
import { logger } from '@/lib/logger'

const UNSUPPORTED_MESSAGE = 'Session spawning is disabled in OpenClaw-native mode. Mission Control no longer exposes older spawn shims, and OpenClaw 2026.3.8 still has open upstream ACP/session spawn regressions. Use existing agents or the OpenClaw UI until upstream native spawning stabilizes.'

export async function POST(request: NextRequest) {
  const auth = requireRole(request, 'operator')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  logger.warn('Spawn requested but disabled in OpenClaw-native mode')
  return NextResponse.json(
    {
      success: false,
      supported: false,
      error: UNSUPPORTED_MESSAGE,
    },
    { status: 501 }
  )
}

export async function GET(request: NextRequest) {
  const auth = requireRole(request, 'viewer')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  return NextResponse.json({
    supported: false,
    history: [],
    message: UNSUPPORTED_MESSAGE,
  })
}
