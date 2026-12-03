import mongoose from 'mongoose';

const projectFileSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    project_id: {
      type: String,
      required: true,
      index: true,
    },
    filename: {
      type: String,
      required: true,
    },
    ext: {
      type: String,
      required: true,
    },
    size_bytes: {
      type: Number,
      default: 0,
    },
    sha256: {
      type: String,
      required: true,
    },
    chunk_count: {
      type: Number,
      default: 0,
    },
    table_name: {
      type: String,
      default: '',
    },
    csv_content: {
      type: String,
      default: '',
    },
    created_at: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

projectFileSchema.index({ project_id: 1, filename: 1 });

export const ProjectFile = mongoose.model('ProjectFile', projectFileSchema);
