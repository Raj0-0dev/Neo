import mongoose from 'mongoose';

const feedbackSchema = new mongoose.Schema(
  {
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    rating: {
      type: String,
      enum: ['up', 'down'],
      required: true,
    },
    category: {
      type: String,
      enum: ['accurate', 'missing_evidence', 'hallucination', 'wrong_citation', 'other'],
      default: 'other',
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
  },
  { timestamps: true },
);

export const Feedback = mongoose.model('Feedback', feedbackSchema);
