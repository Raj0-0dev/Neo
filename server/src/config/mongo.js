import mongoose from 'mongoose';
import { env } from './env.js';

const READY_STATE_MAP = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Connect to MongoDB using the configured MONGODB_URI.
 * Returns true on success or false if connection fails so callers can degrade gracefully.
 */
export async function connectMongo() {
  if (mongoose.connection.readyState === 1) {
    return true;
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    return true;
  } catch (err) {
    console.error('[mongo] Connection failed:', err.message);
    return false;
  }
}

/**
 * Return the human-readable Mongoose connection state.
 */
export function getMongoStatus() {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'unknown';
}

/**
 * Close the Mongoose connection cleanly.
 */
export async function closeMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
