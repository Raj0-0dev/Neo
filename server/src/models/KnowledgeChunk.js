import mongoose from 'mongoose';

const knowledgeChunkSchema = new mongoose.Schema(
  {
    projectId: {
      type: String,
      required: true,
      default: 'mwi',
      index: true,
    },
    fileId: {
      type: String,
      default: '',
      index: true,
    },
    chunk_id: {
      type: String,
      required: true,
      unique: true,
    },
    source_type: {
      type: String,
      required: true,
      default: 'document',
      index: true,
    },
    filename: {
      type: String,
      required: true,
      index: true,
    },
    citation_tag: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      default: '',
    },
    section: {
      type: String,
      default: '',
    },
    timestamp_utc: {
      type: String,
      default: '',
      index: true,
    },
    parent_email_id: {
      type: String,
      default: '',
    },
    entity_ids: {
      type: [String],
      default: [],
      index: true,
    },
    text: {
      type: String,
      required: true,
    },
    vector: {
      type: [Number],
      required: true,
    },
  },
  { timestamps: true },
);

knowledgeChunkSchema.index(
  {
    text: 'text',
    title: 'text',
    section: 'text',
    filename: 'text',
  },
  {
    name: 'knowledge_text_index',
    weights: {
      title: 4,
      section: 3,
      filename: 2,
      text: 1,
    },
  },
);

export const KnowledgeChunk = mongoose.model('KnowledgeChunk', knowledgeChunkSchema);
