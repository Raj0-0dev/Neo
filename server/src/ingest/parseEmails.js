import fs from 'node:fs';
import path from 'node:path';
import { makeChunk, splitMarkdownTableAware } from './chunkUtils.js';

/**
 * Parse all corporate emails in mwi_dataset/emails/emails.json, inlining
 * attachment contents onto parent emails and indexing standalone attachment chunks.
 */
export function parseEmails(datasetDir) {
  const emailsDir = path.join(datasetDir, 'emails');
  const attachmentsDir = path.join(emailsDir, 'attachments');
  const emails = JSON.parse(fs.readFileSync(path.join(emailsDir, 'emails.json'), 'utf8'));

  const attachmentCache = new Map();
  if (fs.existsSync(attachmentsDir)) {
    for (const file of fs.readdirSync(attachmentsDir)) {
      const fullPath = path.join(attachmentsDir, file);
      if (fs.statSync(fullPath).isFile()) {
        attachmentCache.set(file, fs.readFileSync(fullPath, 'utf8').trim());
      }
    }
  }

  const chunks = [];
  let inlinedAttachments = 0;
  let separateAttachmentChunks = 0;

  for (const email of emails) {
    const participants = Array.from(
      new Set([email.sender, ...(email.recipients || []), ...(email.cc || [])].filter(Boolean)),
    );
    const attachmentNames = Array.isArray(email.attachments) ? email.attachments : [];

    const headerLines = [
      `Email ID: ${email.email_id}`,
      `Thread ID: ${email.thread_id}`,
      `Date (UTC): ${email.timestamp_utc}`,
      `From: ${email.sender}`,
      `To: ${(email.recipients || []).join(', ')}`,
    ];
    if (email.cc && email.cc.length > 0) {
      headerLines.push(`Cc: ${email.cc.join(', ')}`);
    }
    headerLines.push(`Subject: ${email.subject}`);
    if (attachmentNames.length > 0) {
      headerLines.push(`Attachments: ${attachmentNames.join(', ')}`);
    }

    const bodySections = [headerLines.join('\n'), '', email.body || ''];

    // Inline attachment contents directly onto the parent email chunk
    for (const attName of attachmentNames) {
      const attContent = attachmentCache.get(attName);
      if (attContent) {
        inlinedAttachments += 1;
        bodySections.push('', `--- INLINE ATTACHMENT: ${attName} ---`, attContent);
      }
    }

    const emailBody = bodySections.join('\n');
    const blocks = splitMarkdownTableAware(emailBody, 4500);

    blocks.forEach((block, idx) => {
      const suffix = blocks.length > 1 ? `_part${idx + 1}` : '';
      chunks.push(
        makeChunk({
          chunkId: `email::${email.email_id}${suffix}`,
          sourceType: 'email',
          filename: 'emails.json',
          citationTag: `[EMAIL: ${email.email_id}]`,
          title: email.subject,
          section: `Thread ${email.thread_id}${blocks.length > 1 ? ` (part ${idx + 1})` : ''}`,
          timestampUtc: email.timestamp_utc,
          participants,
          parentEmailId: email.email_id,
          body: block.content,
        }),
      );
    });

    // Also index each external attachment separately with parent_email_id
    for (const attName of attachmentNames) {
      const attContent = attachmentCache.get(attName);
      if (!attContent) continue;

      const attBlocks = splitMarkdownTableAware(attContent, 2400);
      attBlocks.forEach((block, idx) => {
        separateAttachmentChunks += 1;
        const suffix = attBlocks.length > 1 ? `_part${idx + 1}` : '';
        chunks.push(
          makeChunk({
            chunkId: `email_att::${email.email_id}::${attName}${suffix}`,
            sourceType: 'email_attachment',
            filename: attName,
            citationTag: `[EMAIL: ${email.email_id}]`,
            title: `Attachment ${attName} (from ${email.email_id}: ${email.subject})`,
            section: `Attachment ${attName}`,
            timestampUtc: email.timestamp_utc,
            participants,
            parentEmailId: email.email_id,
            body: block.content,
          }),
        );
      });
    }
  }

  return {
    chunks,
    stats: {
      totalEmails: emails.length,
      inlinedAttachments,
      separateAttachmentChunks,
    },
  };
}
