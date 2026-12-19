import http from 'http'
import { createApp } from './app'
import { connectDB, disconnectDB } from './config/db'
import { env } from './config/env'
import { User } from './models/User'
import { seedCatalog } from './seed/seedData'
import { initializeFirebaseAdmin } from './services/firebaseAdmin'
import { startReminderScheduler } from './services/reminders'

let server: http.Server | null = null
let shuttingDown = false

async function shutdown(signal: string, exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[Healix API] Received ${signal} — closing HTTP server and database cleanly...`)

  const forceTimer = setTimeout(() => {
    console.warn('[Healix API] Forced exit after graceful shutdown timeout.')
    process.exit(exitCode)
  }, 5000)
  forceTimer.unref()

  try {
    if (server) {
      await new Promise<void>((resolve) => {
        server!.close(() => resolve())
      })
    }
    await disconnectDB()
  } catch (err) {
    console.error('[Healix API] Error during shutdown:', err instanceof Error ? err.message : err)
  } finally {
    clearTimeout(forceTimer)
    process.exit(exitCode)
  }
}

process.on('SIGINT', () => void shutdown('SIGINT', 0))
process.on('SIGTERM', () => void shutdown('SIGTERM', 0))
process.on('uncaughtException', (err) => {
  console.error('[Healix API] Uncaught exception:', err)
  void shutdown('uncaughtException', 1)
})
process.on('unhandledRejection', (reason) => {
  console.error('[Healix API] Unhandled promise rejection:', reason)
})

async function start() {
  try {
    await connectDB(env.MONGODB_URI, 3)
    console.log('[Healix API] Connected to MongoDB Atlas')
    await User.syncIndexes().catch((err) => {
      console.warn('[Healix API] User index sync warning:', err instanceof Error ? err.message : err)
    })
    const fbStatus = initializeFirebaseAdmin()
    if (fbStatus.configured) {
      console.log(`[Healix API] Firebase Admin SDK initialized (project: ${fbStatus.projectId || 'configured'})`)
    } else {
      console.warn('[Healix API] Firebase Admin SDK not configured yet; Email/Password login remains active.')
    }
    await seedCatalog()
    startReminderScheduler()
  } catch (err) {
    console.error('[Healix API] Failed to connect to MongoDB Atlas:', err instanceof Error ? err.message : err)
    console.error('[Healix API] Check MONGODB_URI and Atlas Network Access (IP allowlist).')
    process.exit(1)
  }

  const app = createApp()
  server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[Healix API] Express server listening on http://0.0.0.0:${env.PORT} (stable port ${env.PORT})`)
  })
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[Healix API] HTTP server error on port ${env.PORT}:`, err.code || err.message)
    void shutdown('serverError', 1)
  })
}

start()
