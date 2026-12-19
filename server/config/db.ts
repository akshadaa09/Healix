import mongoose from 'mongoose'
import { env } from './env'

let listenersAttached = false

export async function connectDB(uri = env.MONGODB_URI, attempts = 3): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose
  }
  if (!uri) {
    throw new Error('MongoDB connection string (MONGODB_URI) is not configured.')
  }
  mongoose.set('strictQuery', true)

  if (!listenersAttached) {
    listenersAttached = true
    mongoose.connection.on('disconnected', () => {
      console.warn('[Healix API] MongoDB connection interrupted — Mongoose will attempt recovery.')
    })
    mongoose.connection.on('reconnected', () => {
      console.log('[Healix API] MongoDB reconnected cleanly.')
    })
  }

  let lastErr: unknown
  for (let i = 1; i <= attempts; i++) {
    try {
      const conn = await mongoose.connect(uri, {
        dbName: env.MONGODB_DB_NAME,
        serverSelectionTimeoutMS: 10000,
      })
      return conn
    } catch (err) {
      lastErr = err
      if (i < attempts) {
        console.warn(`[Healix API] MongoDB connect attempt ${i}/${attempts} failed, retrying in 2s...`)
        await new Promise((r) => setTimeout(r, 2000))
      }
    }
  }
  throw lastErr
}

export async function disconnectDB(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {})
  }
}

export function isDbConnected(): boolean {
  return mongoose.connection.readyState === 1
}
