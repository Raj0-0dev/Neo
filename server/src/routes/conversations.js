import { Router } from 'express';
import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Feedback } from '../models/Feedback.js';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim()
      ? req.query.projectId.trim()
      : null;
    const filter = projectId
      ? projectId === 'mwi'
        ? { $or: [{ projectId: 'mwi' }, { projectId: { $exists: false } }] }
        : { projectId }
      : {};

    const conversations = await Conversation.find(filter)
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .limit(50)
      .lean();
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid conversation ID' });
    }
    const conversation = await Conversation.findById(id).lean();
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    const messages = await Message.find({ conversationId: id })
      .sort({ createdAt: 1 })
      .lean();

    const messageIds = messages.map((m) => m._id);
    const feedbacks = await Feedback.find({ messageId: { $in: messageIds } }).lean();
    const feedbackMap = new Map(feedbacks.map((f) => [f.messageId.toString(), f]));

    const enriched = messages.map((m) => ({
      ...m,
      feedback: feedbackMap.get(m._id.toString()) || null,
    }));

    res.json({ conversation, messages: enriched });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid conversation ID' });
    }
    const deleted = await Conversation.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    await Promise.all([
      Message.deleteMany({ conversationId: id }),
      Feedback.deleteMany({ conversationId: id }),
    ]);
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    next(err);
  }
});

export default router;
