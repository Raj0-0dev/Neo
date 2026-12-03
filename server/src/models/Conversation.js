import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema(
  {
    projectId: {
      type: String,
      required: true,
      default: 'mwi',
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      default: 'New Investigation',
      maxlength: 140,
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true },
);

export const Conversation = mongoose.model('Conversation', conversationSchema);
