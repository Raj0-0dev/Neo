import assert from 'node:assert/strict';
import { verifyGroundedAnswer } from '../src/services/verification/verifier.js';
import { runAgentTurn } from '../src/services/orchestrator/agentLoop.js';
import { closeSqlite } from '../src/config/sqlite.js';

function runUnitTests() {
  const sampleCorpus = {
    citationTags: new Set([
      '[EMAIL: EM-0070]',
      '[SQL: payouts:PAY-9101]',
      '[DOC: Incident_Postmortem_2026_008_CDN.pdf#p1]',
    ]),
    rawText: [
      '[EMAIL: EM-0070] PAY-9101 CR-601 Gross INR 800000 Net INR 720000 subnet 185.220.101.0/24',
      '[SQL: payouts:PAY-9101] {"payout_id":"PAY-9101","creator_id":"CR-601","gross_inr":800000,"status":"PAID"}',
      '[DOC: Incident_Postmortem_2026_008_CDN.pdf#p1] Owner EMP-015 Kabir Deshmukh reason "likely cache miss burst"',
    ].join('\n'),
  };

  // Test 1: Grounded answer with Indian-comma number (8,00,000 <-> 800000) and quoted hedge ignored
  const res1 = verifyGroundedAnswer({
    query: 'What was PAY-9101 for CR-601?',
    answer:
      'Creator CR-601 received payout PAY-9101 for ₹8,00,000 gross [SQL: payouts:PAY-9101], [EMAIL: EM-0070]. Note the postmortem quotes "likely cache miss burst" [DOC: Incident_Postmortem_2026_008_CDN.pdf#p1].',
    turnEvidenceCorpus: sampleCorpus,
  });
  console.log('Test 1 (Grounded HIGH):', {
    score: res1.groundingScore,
    tier: res1.groundingTier,
    coverage: res1.citationCoverage,
    needsRepair: res1.needsRepair,
    durationMs: res1.durationMs,
  });
  assert.equal(res1.groundingTier, 'HIGH');
  assert.equal(res1.needsRepair, false);
  assert.equal(res1.citationCoverage, 1);
  assert.equal(res1.hedgePhrases.length, 0);
  assert.equal(res1.numericWarnings.length, 0);

  // Test 2: Fabricated citation triggers needsRepair + LOW tier
  const res2 = verifyGroundedAnswer({
    query: 'What was PAY-9101?',
    answer: 'Payout PAY-9101 was flagged [SQL: payouts:PAY-9999].',
    turnEvidenceCorpus: sampleCorpus,
  });
  console.log('Test 2 (Fabricated citation):', {
    score: res2.groundingScore,
    tier: res2.groundingTier,
    fabricated: res2.fabricatedCitations,
    needsRepair: res2.needsRepair,
  });
  assert.equal(res2.needsRepair, true);
  assert.equal(res2.groundingTier, 'LOW');
  assert.deepEqual(res2.fabricatedCitations, ['[SQL: payouts:PAY-9999]']);

  // Test 3: Unquoted hedge phrase + unverified entity -> MODERATE
  const res3 = verifyGroundedAnswer({
    query: 'Who owns INC-2026-008?',
    answer: 'EMP-015 probably coordinated with EMP-999 [DOC: Incident_Postmortem_2026_008_CDN.pdf#p1].',
    turnEvidenceCorpus: sampleCorpus,
  });
  console.log('Test 3 (Hedge + unverified entity):', {
    score: res3.groundingScore,
    tier: res3.groundingTier,
    unverifiedEntities: res3.unverifiedEntities,
    hedgePhrases: res3.hedgePhrases,
  });
  assert.equal(res3.needsRepair, false);
  assert.equal(res3.groundingTier, 'MODERATE');
  assert.deepEqual(res3.unverifiedEntities, ['EMP-999']);
  assert.deepEqual(res3.hedgePhrases, ['probably']);
}

async function runLiveIntegrationTest() {
  console.log('\nTest 4 (Live agentLoop + verifier on INC-2026-008):');
  const res = await runAgentTurn({
    query: 'What caused INC-2026-008 and who was the incident owner?',
  });
  console.log('Verification:', {
    groundingScore: res.verification.groundingScore,
    groundingTier: res.verification.groundingTier,
    citationCoverage: res.verification.citationCoverage,
    repaired: res.repaired,
    durationMs: res.verification.durationMs,
    flags: res.verification.unverifiedFlags,
  });
  assert.equal(res.verification.fabricatedCitations.length, 0);
  assert.equal(res.verification.groundingTier, 'HIGH');
  closeSqlite();
}

runUnitTests();
runLiveIntegrationTest().catch((err) => {
  console.error(err);
  process.exit(1);
});
