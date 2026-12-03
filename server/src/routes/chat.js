import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { runAgentTurn } from '../services/orchestrator/agentLoop.js';
import { listProjectFiles } from '../services/projects/projectStore.js';

const router = Router();

const chatBodySchema = z.object({
  conversationId: z.string().optional(),
  projectId: z.string().trim().min(1).max(64).optional().default('mwi'),
  message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
});

function writeSseEvent(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.post('/', async (req, res) => {
  const parsed = chatBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
  }

  const { conversationId, projectId, message } = parsed.data;
  const abortController = new AbortController();

  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    let conversation;
    if (conversationId) {
      if (!mongoose.Types.ObjectId.isValid(conversationId)) {
        return res.status(400).json({ error: 'Invalid conversationId' });
      }
      conversation = await Conversation.findById(conversationId);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversation not found' });
      }
    } else {
      const title = message.length > 72 ? `${message.slice(0, 69)}...` : message;
      conversation = await Conversation.create({
        projectId,
        title,
        lastMessageAt: new Date(),
      });
    }

    const activeProjectId = conversation.projectId || projectId || 'mwi';

    if (activeProjectId !== 'mwi' && (await listProjectFiles(activeProjectId)).length === 0) {
      return res.status(400).json({
        error: 'Please upload at least one file to this project before querying.',
      });
    }

    const recentMessages = await Message.find({ conversationId: conversation._id })
      .sort({ createdAt: -1 })
      .limit(6)
      .lean();
    const history = recentMessages
      .reverse()
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsg = await Message.create({
      conversationId: conversation._id,
      role: 'user',
      content: message,
    });

    // Switch response to SSE stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    writeSseEvent(res, 'meta', {
      conversationId: conversation._id.toString(),
      userMessageId: userMsg._id.toString(),
      title: conversation.title,
    });

    const result = await runAgentTurn({
      query: message,
      projectId: activeProjectId,
      history,
      abortSignal: abortController.signal,
      onStatus: (statusMsg) => {
        writeSseEvent(res, 'status', { message: statusMsg });
      },
      onToken: (delta) => {
        writeSseEvent(res, 'token', { delta });
      },
    });

    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }

    const verificationPayload = {
      ...result.verification,
      repaired: result.repaired,
    };

    const assistantMsg = await Message.create({
      conversationId: conversation._id,
      role: 'assistant',
      content: result.answer,
      citations: result.citations,
      verification: verificationPayload,
      trace: result.trace,
    });

    conversation.lastMessageAt = new Date();
    await conversation.save();

    writeSseEvent(res, 'done', {
      messageId: assistantMsg._id.toString(),
      conversationId: conversation._id.toString(),
      answer: result.answer,
      citations: result.citations,
      verification: verificationPayload,
      repaired: result.repaired,
      trace: result.trace,
    });
    res.end();
  } catch (err) {
    console.error('[chat] SSE error:', err);
    if (res.headersSent) {
      writeSseEvent(res, 'error', { error: err.message || 'Chat stream failed' });
      if (!res.writableEnded) res.end();
    } else {
      res.status(500).json({ error: err.message || 'Chat failed' });
    }
  }
});

export default router;
