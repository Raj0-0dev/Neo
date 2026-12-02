/**
 * Compact schema, enum, temporal, and cross-DB join reference for query_enterprise_db.
 */
export const ENTERPRISE_SCHEMA_PROMPT = `
MWI Enterprise SQLite Schema (READ-ONLY)
Conventions:
- All timestamps are strict UTC ISO-8601 (YYYY-MM-DDTHH:MM:SSZ). Convert IST (UTC+05:30) to UTC before querying.
- Currency is Indian Rupees (INR / ₹). Store/filter numeric amounts without commas (e.g. 800000).
- Window: 2026-07-01T00:00:00Z to 2026-11-25T23:59:59Z.

Main Enterprise Tables (mwi_enterprise.db):
1. employees(emp_id PK, name, role, department, email, manager_id, workstation_ip)
2. role_permissions(perm_id PK, emp_id FK->employees, permission_scope, granted_at, revoked_at)
   - TEMPORAL RULE: Always check historical access at event_time using:
     granted_at <= event_time AND (revoked_at IS NULL OR revoked_at > event_time)
3. agencies(agency_id PK, name, contact_email, commission_pct, created_at)
4. creators(creator_id PK, handle, tier, watch_hours_q3, kyc_status, agency_id FK->agencies, ad_split_pct)
   - tier: 'Partner' | 'Affiliate' | 'Standard'
   - kyc_status: 'VERIFIED' | 'PENDING' | 'REJECTED'
5. channel_status(creator_id PK/FK->creators, is_live, strike_count, discovery_throttle_flag, updated_by FK->employees, updated_at)
6. dmca_strikes(strike_id PK, creator_id FK->creators, claimant, content_reference, issued_at, status)
   - status: 'ACTIVE' | 'RESOLVED' | 'APPEALED'
7. projects(project_id PK, name, lead_emp_id FK->employees, department, status, target_date)
   - status: 'COMPLETED' | 'ACTIVE' | 'DELAYED'
8. transactions(txn_id PK, viewer_id, creator_id FK->creators, item_type, amount_inr, status, created_at)
   - item_type: 'SUBSCRIPTION' | 'SUPER_CROWN' | 'MWI_GEMS'
   - status: 'COMPLETED' | 'FAILED_REVERSAL' | 'REFUNDED'
9. payouts(payout_id PK, creator_id FK->creators, gross_inr, platform_fee_inr, net_inr, status, approved_by FK->employees, paid_at)
   - status: 'PAID' | 'FROZEN' | 'PENDING'
10. fraud_overrides(override_id PK, creator_id FK->creators, analyst_id FK->employees, reason, created_at)
11. incidents(incident_id PK, title, severity, detected_at, notified_at, owner_id FK->employees)
    - severity: 'SEV-1' | 'SEV-2' | 'SEV-3'

Attached Log/CSV Tables (schema prefix \`logs.\`):
12. logs.gifting_events_log(id, line_number, timestamp_utc, viewer_id, viewer_created_at, viewer_ip, creator_id, item_type, amount_inr)
    - item_type: 'MEGA_CHEER' | 'MWI_GEMS' | 'NEON_ROSE' | 'STAR_BADGE' | 'SUPER_CROWN'
13. logs.payment_gateway_log(id, line_number, timestamp_utc, txn_id, gateway_ref, event_type, amount_inr, status, error_code)
    - event_type: 'AUTH_INIT' | 'CHARGEBACK_REVERSAL' | 'PAYMENT_CAPTURED' | 'REFUND_FAILED' | 'REFUND_INIT' | 'SETTLEMENT_POSTED' | 'WEBHOOK_CONFIRMED'
    - status: 'FAILED' | 'SUCCESS'
    - Cross-DB join: transactions.txn_id = logs.payment_gateway_log.txn_id
14. logs.cloud_acl_audit_log(id, line_number, timestamp_utc, actor_ip, resource, action, status, details, emp_id)
    - action: 'ASSUME_ROLE' | 'GET_BUCKET_ACL' | 'GET_OBJECT' | 'HEAD_OBJECT' | 'KMS_DECRYPT' | 'LIST_BUCKET' | 'PUT_BUCKET_ACL' | 'PUT_OBJECT'
    - status: 'DENIED' | 'SUCCESS'
15. logs.system_logs(id, filename, line_number, timestamp_utc, level, emp_id, creator_id, ip, event_or_action, status, raw_line)
    - filename: 'auth_access.log' | 'moderation_audit.log' | 'rtmp_ingest.log'

Notes:
- Entities like CR-512, CR-601..603, PAY-9101..9103, EMP-087/119/125 may appear in docs/emails/logs even if absent from mwi_enterprise.db.
- Push WHERE, GROUP BY, ORDER BY, and aggregations into SQL rather than fetching raw bulk rows.
`.trim();
