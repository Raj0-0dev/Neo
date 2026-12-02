import {
  getEntityProfile,
  getIncidentBundle,
  getThread,
} from '../tools/bundleTools.js';
import { searchLogs } from '../tools/logTool.js';

const ENTITY_ID_REGEX = /\b(?:EMP|CR|AG|PAY|TXN)-\d{2,6}\b/gi;
const INCIDENT_ID_REGEX = /\bINC-\d{4}-\d{3,4}\b/gi;
const THREAD_ID_REGEX = /\b(?:EM|THR|SL)-\d{4}\b/gi;
const IP_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

function uniqueMatches(text, regex, maxCount) {
  const matches = text.match(regex) || [];
  const unique = Array.from(new Set(matches.map((m) => m.toUpperCase())));
  return unique.slice(0, maxCount);
}

/**
 * <1ms regex detector that triggers parallel pre-fetches for explicit IDs and IPs.
 */
export async function runPreflight(query) {
  if (!query || typeof query !== 'string') {
    return { detectedIds: {}, results: [] };
  }

  const entityIds = uniqueMatches(query, ENTITY_ID_REGEX, 4);
  const incidentIds = uniqueMatches(query, INCIDENT_ID_REGEX, 2);
  const threadIds = uniqueMatches(query, THREAD_ID_REGEX, 3);
  const ips = uniqueMatches(query, IP_REGEX, 2);

  const tasks = [];

  for (const id of entityIds) {
    tasks.push(
      getEntityProfile(id).then((data) => ({
        kind: 'entity_profile',
        id,
        data,
      })),
    );
  }

  for (const incId of incidentIds) {
    tasks.push(
      getIncidentBundle(incId).then((data) => ({
        kind: 'incident_bundle',
        id: incId,
        data,
      })),
    );
  }

  for (const thrId of threadIds) {
    tasks.push(
      Promise.resolve(getThread(thrId)).then((data) => ({
        kind: 'thread',
        id: thrId,
        data,
      })),
    );
  }

  for (const ip of ips) {
    tasks.push(
      Promise.resolve(searchLogs({ ip, limit: 15 })).then((data) => ({
        kind: 'ip_logs',
        id: ip,
        data,
      })),
    );
  }

  const results = await Promise.all(tasks);
  return {
    detectedIds: { entityIds, incidentIds, threadIds, ips },
    results,
  };
}
