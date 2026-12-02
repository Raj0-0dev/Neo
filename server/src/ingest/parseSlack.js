import fs from 'node:fs';
import path from 'node:path';
import { makeChunk } from './chunkUtils.js';

const WINDOW_MAX_MESSAGES = 8;
const WINDOW_MAX_MS = 30 * 60 * 1000;
const THREAD_MAX_MESSAGES = 12;

/**
 * Format a single enriched Slack line with message ID, timestamp, user name, EMP ID, and role.
 */
function formatSlackLine(msg, userMap) {
  const user = userMap.get(msg.user_id) || {};
  const name = user.name || user.display_name || msg.user_id;
  const empId = msg.emp_id || user.emp_id || 'EMP-UNK';
  const role = user.role || 'Staff';
  return `[${msg.message_id} | ${msg.timestamp_utc} | ${name} (${empId}, ${role})]: ${msg.text}`;
}

/**
 * Group Slack messages by (channel_id, thread_ts) or 8-msg / 30-min windows when unthreaded.
 */
function groupSlackMessages(messages) {
  const threadedBuckets = new Map();
  const unthreadedByChannel = new Map();

  const sorted = [...messages].sort((a, b) =>
    a.timestamp_utc.localeCompare(b.timestamp_utc),
  );

  for (const msg of sorted) {
    if (msg.thread_ts) {
      const key = `${msg.channel_id}::${msg.thread_ts}`;
      if (!threadedBuckets.has(key)) threadedBuckets.set(key, []);
      threadedBuckets.get(key).push(msg);
    } else {
      if (!unthreadedByChannel.has(msg.channel_id)) {
        unthreadedByChannel.set(msg.channel_id, []);
      }
      unthreadedByChannel.get(msg.channel_id).push(msg);
    }
  }

  const groups = [];

  for (const [, bucket] of threadedBuckets.entries()) {
    for (let i = 0; i < bucket.length; i += THREAD_MAX_MESSAGES) {
      groups.push({
        isThread: true,
        messages: bucket.slice(i, i + THREAD_MAX_MESSAGES),
      });
    }
  }

  for (const [, channelMsgs] of unthreadedByChannel.entries()) {
    let window = [];
    for (const msg of channelMsgs) {
      if (window.length === 0) {
        window.push(msg);
        continue;
      }
      const prevTime = Date.parse(window[window.length - 1].timestamp_utc);
      const currTime = Date.parse(msg.timestamp_utc);
      if (window.length >= WINDOW_MAX_MESSAGES || currTime - prevTime > WINDOW_MAX_MS) {
        groups.push({ isThread: false, messages: window });
        window = [msg];
      } else {
        window.push(msg);
      }
    }
    if (window.length > 0) {
      groups.push({ isThread: false, messages: window });
    }
  }

  groups.sort((a, b) =>
    a.messages[0].timestamp_utc.localeCompare(b.messages[0].timestamp_utc),
  );

  return groups;
}

/**
 * Parse and enrich all 650 Slack messages using users.json and channels.json.
 */
export function parseSlack(datasetDir) {
  const slackDir = path.join(datasetDir, 'slack');
  const channels = JSON.parse(fs.readFileSync(path.join(slackDir, 'channels.json'), 'utf8'));
  const users = JSON.parse(fs.readFileSync(path.join(slackDir, 'users.json'), 'utf8'));
  const messages = JSON.parse(fs.readFileSync(path.join(slackDir, 'messages.json'), 'utf8'));

  const channelMap = new Map(channels.map((c) => [c.channel_id, c]));
  const userMap = new Map(users.map((u) => [u.user_id, u]));
  const groups = groupSlackMessages(messages);

  const chunks = groups.map((group, idx) => {
    const first = group.messages[0];
    const last = group.messages[group.messages.length - 1];
    const channel = channelMap.get(first.channel_id) || {};
    const channelName = first.channel_name || channel.channel_name || first.channel_id;

    const participants = Array.from(
      new Set(
        group.messages.map((m) => {
          const u = userMap.get(m.user_id);
          return u ? `${u.name} (${m.emp_id || u.emp_id})` : m.emp_id || m.user_id;
        }),
      ),
    );

    const lines = group.messages.map((m) => formatSlackLine(m, userMap));
    const headerNote = channel.topic
      ? `Channel: ${channelName} (${channel.topic})`
      : `Channel: ${channelName}`;

    return makeChunk({
      chunkId: `slack::${first.channel_id}::${first.message_id}_${idx + 1}`,
      sourceType: 'slack',
      filename: 'messages.json',
      citationTag: `[SLACK: ${first.message_id}]`,
      title: `${channelName} (${first.message_id}..${last.message_id})`,
      section: group.isThread ? `Thread ${first.thread_ts}` : 'Channel Window',
      timestampUtc: first.timestamp_utc,
      participants,
      body: `${headerNote}\n${lines.join('\n')}`,
    });
  });

  return {
    chunks,
    stats: {
      totalMessages: messages.length,
      totalChannels: channels.length,
      totalUsers: users.length,
      chunkGroups: groups.length,
    },
  };
}
