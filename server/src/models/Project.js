import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    is_default: {
      type: Boolean,
      default: false,
    },
    created_at: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

export const Project = mongoose.model('Project', projectSchema);
