import { NextRequest, NextResponse } from 'next/server'
import { getDatabase, Notification, db_helpers } from '@/lib/db'
import { invokeAgentTurn, configuredOpenClawAgentId } from '@/lib/openclaw-native'
import { findSessionKeyForAgent } from '@/lib/sessions'
import { requireRole } from '@/lib/auth'
import { logger } from '@/lib/logger'

export async function POST(request: NextRequest) {
  const auth = requireRole(request, 'operator')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const db = getDatabase()
    const body = await request.json().catch(() => ({}))
    const { agent_filter, limit = 50, dry_run = false } = body

    let query = `
      SELECT n.*, a.session_key, a.config
      FROM notifications n
      LEFT JOIN agents a ON n.recipient = a.name
      WHERE n.delivered_at IS NULL
    `
    const params: any[] = []

    if (agent_filter) {
      query += ' AND n.recipient = ?'
      params.push(agent_filter)
    }

    query += ' ORDER BY n.created_at ASC LIMIT ?'
    params.push(limit)

    const undeliveredNotifications = db.prepare(query).all(...params) as (Notification & {
      session_key?: string
      config?: string
    })[]

    if (undeliveredNotifications.length === 0) {
      return NextResponse.json({
        status: 'success',
        message: 'No undelivered notifications found',
        processed: 0,
        delivered: 0,
        errors: [],
      })
    }

    let deliveredCount = 0
    let errorCount = 0
    const errors: any[] = []
    const deliveryResults: any[] = []
    const markDeliveredStmt = db.prepare('UPDATE notifications SET delivered_at = ? WHERE id = ?')

    for (const notification of undeliveredNotifications) {
      try {
        const sessionKey = notification.session_key || findSessionKeyForAgent(notification.recipient)
        const agentId = configuredOpenClawAgentId(notification.recipient, notification.config || null)
        const message = formatNotificationMessage(notification)

        if (!dry_run) {
          await invokeAgentTurn({
            message,
            sessionKey,
            agentId,
            deliver: false,
            timeoutMs: 10000,
          })

          const now = Math.floor(Date.now() / 1000)
          markDeliveredStmt.run(now, notification.id)

          deliveredCount++
          deliveryResults.push({
            notification_id: notification.id,
            recipient: notification.recipient,
            target: sessionKey || agentId,
            delivered_at: now,
            status: 'delivered',
          })

          db_helpers.logActivity(
            'notification_delivered',
            'notification',
            notification.id,
            'system',
            `Notification delivered to ${notification.recipient}`,
            {
              notification_type: notification.type,
              session_key: sessionKey || null,
              agent_id: agentId,
              title: notification.title,
            }
          )
        } else {
          deliveryResults.push({
            notification_id: notification.id,
            recipient: notification.recipient,
            target: sessionKey || agentId,
            status: 'dry_run',
            message,
          })
          deliveredCount++
        }
      } catch (error: any) {
        errorCount++
        errors.push({
          notification_id: notification.id,
          recipient: notification.recipient,
          error: error.message,
        })

        logger.error({ err: error, notificationId: notification.id, recipient: notification.recipient }, 'Failed to deliver notification')
      }
    }

    db_helpers.logActivity(
      'notification_delivery_batch',
      'system',
      0,
      'notification_daemon',
      `Processed ${undeliveredNotifications.length} notifications: ${deliveredCount} delivered, ${errorCount} failed`,
      {
        total_processed: undeliveredNotifications.length,
        delivered: deliveredCount,
        errors: errorCount,
        dry_run,
        agent_filter: agent_filter || null,
      }
    )

    return NextResponse.json({
      status: 'success',
      message: `Processed ${undeliveredNotifications.length} notifications`,
      total_processed: undeliveredNotifications.length,
      delivered: deliveredCount,
      errors: errorCount,
      dry_run,
      delivery_results: deliveryResults,
      error_details: errors,
    })
  } catch (error) {
    logger.error({ err: error }, 'POST /api/notifications/deliver error')
    return NextResponse.json({ error: 'Failed to deliver notifications' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = requireRole(request, 'viewer')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const db = getDatabase();
    const { searchParams } = new URL(request.url);
    const agent = searchParams.get('agent');

    let baseQuery = 'SELECT COUNT(*) as count FROM notifications';
    let params: any[] = [];

    if (agent) {
      baseQuery += ' WHERE recipient = ?';
      params.push(agent);
    }

    const totalNotifications = db.prepare(baseQuery).get(...params) as { count: number };
    const undeliveredCount = db.prepare(
      baseQuery + (agent ? ' AND' : ' WHERE') + ' delivered_at IS NULL'
    ).get(...params) as { count: number };
    const deliveredCount = db.prepare(
      baseQuery + (agent ? ' AND' : ' WHERE') + ' delivered_at IS NOT NULL'
    ).get(...params) as { count: number };

    const recentDeliveries = db.prepare(`
      SELECT 
        recipient,
        type,
        title,
        delivered_at,
        created_at,
        (delivered_at - created_at) as delivery_delay_seconds
      FROM notifications
      WHERE delivered_at IS NOT NULL
      ${agent ? 'AND recipient = ?' : ''}
      ORDER BY delivered_at DESC
      LIMIT 20
    `).all(...(agent ? [agent] : []));

    return NextResponse.json({
      total_notifications: totalNotifications.count,
      undelivered: undeliveredCount.count,
      delivered: deliveredCount.count,
      delivery_rate: totalNotifications.count > 0
        ? ((deliveredCount.count / totalNotifications.count) * 100).toFixed(1)
        : '0.0',
      recent_deliveries: recentDeliveries
    });
  } catch (error) {
    logger.error({ err: error }, 'GET /api/notifications/deliver error');
    return NextResponse.json({ error: 'Failed to get delivery status' }, { status: 500 });
  }
}

function formatNotificationMessage(notification: Notification): string {
  let message = `🔔 ${notification.title}\n\n${notification.message}`;

  if (notification.type === 'mention') {
    message = `📣 You were mentioned\n\n${notification.message}`;
  } else if (notification.type === 'assignment') {
    message = `📋 New assignment\n\n${notification.message}`;
  } else if (notification.type === 'status_change') {
    message = `🔄 Status update\n\n${notification.message}`;
  } else if (notification.type === 'due_date') {
    message = `⏰ Due date reminder\n\n${notification.message}`;
  }

  if (notification.source_type && notification.source_id) {
    message += `\n\nSource: ${notification.source_type} #${notification.source_id}`;
  }

  return message;
}
