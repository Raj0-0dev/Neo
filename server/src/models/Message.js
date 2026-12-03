import mongoose from 'mongoose';

const verificationSchema = new mongoose.Schema(
  {
    groundingScore: { type: Number, default: 100 },
    groundingTier: { type: String, enum: ['HIGH', 'MODERATE', 'LOW'], default: 'HIGH' },
    citationCoverage: { type: Number, default: 1 },
    emittedCitations: { type: [String], default: [] },
    validCitations: { type: [String], default: [] },
    fabricatedCitations: { type: [String], default: [] },
    unverifiedEntities: { type: [String], default: [] },
    numericWarnings: { type: [String], default: [] },
    hedgePhrases: { type: [String], default: [] },
    unverifiedFlags: { type: [String], default: [] },
    repaired: { type: Boolean, default: false },
    durationMs: { type: Number, default: 0 },
    claimAudit: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    citations: {
      type: [String],
      default: [],
    },
    verification: {
      type: verificationSchema,
      default: null,
    },
    trace: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true },
);

export const Message = mongoose.model('Message', messageSchema);
