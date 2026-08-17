// Push notification (FCM). Stub เมื่อไม่มี FCM_SERVER_KEY (dev)
import type { Env } from '../types';

export type PushPayload = { title: string; body: string; data?: Record<string, string> };

/** ส่ง push ไปยังทุก device token ของ user (best-effort) */
export async function pushToUser(env: Env, userId: string, payload: PushPayload): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT token, platform FROM device_tokens WHERE user_id = ?`,
  ).bind(userId).all<{ token: string; platform: string }>();

  if (!env.FCM_SERVER_KEY) {
    console.log(`[push:stub] -> user ${userId} (${results.length} devices):`, payload.title, '/', payload.body);
    return;
  }

  await Promise.all(
    results.map((d) =>
      fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: { Authorization: `key=${env.FCM_SERVER_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: d.token, notification: { title: payload.title, body: payload.body }, data: payload.data }),
      }).catch((e) => console.error('push error', e)),
    ),
  );
}
