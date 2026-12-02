import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { connectMongo, closeMongo } from '../src/config/mongo.js';
import { getEnterpriseDb, closeSqlite } from '../src/config/sqlite.js';

async function main() {
  getEnterpriseDb();
  const connected = await connectMongo();
  assert.equal(connected, true, 'MongoDB must connect for API tests');

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  let testConvId = null;

  try {
    // 1. Health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = await healthRes.json();
    console.log('1. /api/health:', healthRes.status, health);
    assert.equal(healthRes.status, 200);
    assert.equal(health.ok, true);

    // 2. POST /api/chat SSE
    console.log('2. POST /api/chat (SSE)...');
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Who owned INC-2026-008 and what was the notification time?',
      }),
    });
    assert.equal(chatRes.status, 200);
    const sseText = await chatRes.text();
    const events = sseText
      .trim()
      .split('\n\n')
      .map((block) => {
        const lines = block.split('\n');
        const evt = lines.find((l) => l.startsWith('event:'))?.slice(6).trim();
        const dataStr = lines.find((l) => l.startsWith('data:'))?.slice(5).trim();
        return { event: evt, data: dataStr ? JSON.parse(dataStr) : null };
      });

    const metaEvt = events.find((e) => e.event === 'meta');
    const statusEvts = events.filter((e) => e.event === 'status');
    const tokenEvts = events.filter((e) => e.event === 'token');
    const doneEvt = events.find((e) => e.event === 'done');

    assert.ok(metaEvt?.data?.conversationId, 'meta event must include conversationId');
    assert.ok(statusEvts.length >= 1, 'at least 1 status event expected');
    assert.ok(tokenEvts.length >= 1, 'at least 1 token event expected');
    assert.ok(doneEvt?.data?.messageId, 'done event must include messageId');

    testConvId = metaEvt.data.conversationId;
    const assistantMsgId = doneEvt.data.messageId;
    console.log('   SSE ok -> conv:', testConvId, 'tokens:', tokenEvts.length, 'tier:', doneEvt.data.verification?.groundingTier);

    // 3. Conversations list & detail
    const convList = await (await fetch(`${baseUrl}/api/conversations`)).json();
    assert.ok(convList.conversations.some((c) => c._id === testConvId));
    const convDetail = await (await fetch(`${baseUrl}/api/conversations/${testConvId}`)).json();
    assert.equal(convDetail.messages.length, 2);
    console.log('3. /api/conversations ok -> messages:', convDetail.messages.length);

    // 4. Evidence endpoints (all 5 types)
    const evChecks = [
      ['DOC', 'Incident_Postmortem_2026_008_CDN.pdf#p1'],
      ['EMAIL', 'EM-0070'],
      ['SLACK', 'SL-0073'],
      ['SQL', 'incidents:INC-2026-008'],
      ['LOG', 'cloud_acl_audit.json:7108'],
    ];
    for (const [type, ref] of evChecks) {
      const evRes = await fetch(
        `${baseUrl}/api/evidence?type=${encodeURIComponent(type)}&ref=${encodeURIComponent(ref)}`,
      );
      const evJson = await evRes.json();
      assert.equal(evRes.status, 200, `Evidence ${type} ${ref} failed`);
      assert.equal(evJson.ok, true);
    }
    console.log('4. /api/evidence ok for DOC, EMAIL, SLACK, SQL, LOG');

    // 5. Feedback & Monitor
    const fbRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messageId: assistantMsgId,
        rating: 'up',
        category: 'accurate',
        comment: 'Verified test feedback',
      }),
    });
    assert.equal(fbRes.status, 201);
    const monJson = await (await fetch(`${baseUrl}/api/monitor`)).json();
    console.log('5. /api/feedback & /api/monitor ok -> totalQueries:', monJson.totalQueries, 'avgScore:', monJson.avgGroundingScore);
    assert.ok(monJson.totalQueries >= 1);

    // 6. Delete test conversation
    const delRes = await fetch(`${baseUrl}/api/conversations/${testConvId}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
    console.log('6. DELETE /api/conversations/:id ok (test data cleaned up)');
  } finally {
    server.close();
    closeSqlite();
    await closeMongo();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
