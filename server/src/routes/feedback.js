import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Message } from '../models/Message.js';
import { Feedback } from '../models/Feedback.js';

const router = Router();

const feedbackSchema = z.object({
  messageId: z.string().min(1),
  rating: z.enum(['up', 'down']),
  category: z
    .enum(['accurate', 'missing_evidence', 'hallucination', 'wrong_citation', 'other'])
    .optional(),
  comment: z.string().trim().max(1000).optional(),
});

router.post('/', async (req, res, next) => {
  try {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    }

    const { messageId, rating, category, comment } = parsed.data;
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ error: 'Invalid messageId' });
    }

    const msg = await Message.findById(messageId);
    if (!msg) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const feedback = await Feedback.findOneAndUpdate(
      { messageId: msg._id },
      {
        messageId: msg._id,
        conversationId: msg.conversationId,
        rating,
        category: category || (rating === 'up' ? 'accurate' : 'other'),
        comment: comment || '',
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    res.status(201).json({ ok: true, feedback });
  } catch (err) {
    next(err);
  }
});

export default router;
