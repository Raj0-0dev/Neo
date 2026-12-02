import { Router } from 'express';
import { Message } from '../models/Message.js';
import { Feedback } from '../models/Feedback.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const [assistantAgg, feedbackAgg, recentFlagged] = await Promise.all([
      Message.aggregate([
        { $match: { role: 'assistant' } },
        {
          $group: {
            _id: null,
            totalQueries: { $sum: 1 },
            avgGroundingScore: { $avg: '$verification.groundingScore' },
            avgCitationCoverage: { $avg: '$verification.citationCoverage' },
            highCount: {
              $sum: { $cond: [{ $eq: ['$verification.groundingTier', 'HIGH'] }, 1, 0] },
            },
            moderateCount: {
              $sum: { $cond: [{ $eq: ['$verification.groundingTier', 'MODERATE'] }, 1, 0] },
            },
            lowCount: {
              $sum: { $cond: [{ $eq: ['$verification.groundingTier', 'LOW'] }, 1, 0] },
            },
            repairedCount: {
              $sum: { $cond: [{ $eq: ['$verification.repaired', true] }, 1, 0] },
            },
          },
        },
      ]),
      Feedback.aggregate([
        {
          $group: {
            _id: null,
            totalFeedback: { $sum: 1 },
            upCount: { $sum: { $cond: [{ $eq: ['$rating', 'up'] }, 1, 0] } },
            downCount: { $sum: { $cond: [{ $eq: ['$rating', 'down'] }, 1, 0] } },
            hallucinationReports: {
              $sum: { $cond: [{ $eq: ['$category', 'hallucination'] }, 1, 0] },
            },
            wrongCitationReports: {
              $sum: { $cond: [{ $eq: ['$category', 'wrong_citation'] }, 1, 0] },
            },
          },
        },
      ]),
      Message.find({
        role: 'assistant',
        $or: [
          { 'verification.groundingTier': { $in: ['MODERATE', 'LOW'] } },
          { 'verification.repaired': true },
        ],
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .select('conversationId content verification createdAt')
        .lean(),
    ]);

    const stats = assistantAgg[0] || {
      totalQueries: 0,
      avgGroundingScore: 0,
      avgCitationCoverage: 0,
      highCount: 0,
      moderateCount: 0,
      lowCount: 0,
      repairedCount: 0,
    };

    const fb = feedbackAgg[0] || {
      totalFeedback: 0,
      upCount: 0,
      downCount: 0,
      hallucinationReports: 0,
      wrongCitationReports: 0,
    };

    const flaggedCount = stats.lowCount + stats.repairedCount;
    const flaggedHallucinationRate =
      stats.totalQueries > 0
        ? Number(((flaggedCount / stats.totalQueries) * 100).toFixed(1))
        : 0;

    res.json({
      totalQueries: stats.totalQueries,
      avgGroundingScore: Number((stats.avgGroundingScore || 0).toFixed(1)),
      avgCitationCoverage: Number(((stats.avgCitationCoverage || 0) * 100).toFixed(1)),
      groundingDistribution: {
        HIGH: stats.highCount,
        MODERATE: stats.moderateCount,
        LOW: stats.lowCount,
      },
      repairedCount: stats.repairedCount,
      flaggedHallucinationRate,
      feedback: fb,
      recentFlagged: recentFlagged.map((m) => ({
        messageId: m._id,
        conversationId: m.conversationId,
        preview: m.content.slice(0, 140),
        groundingTier: m.verification?.groundingTier,
        groundingScore: m.verification?.groundingScore,
        flags: m.verification?.unverifiedFlags || [],
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
