import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { isDbConnected } from './config/db'
import { env } from './config/env'
import { errorHandler } from './middleware/errorHandler'
import { apiRateLimiter } from './middleware/rateLimit'
import adminPortalRoutes from './routes/adminPortal'
import assistantRoutes from './routes/assistant'
import authRoutes from './routes/auth'
import dietRoutes from './routes/diet'
import doctorPortalRoutes from './routes/doctorPortal'
import doctorRoutes from './routes/doctors'
import i18nRoutes from './routes/i18n'
import journeyRoutes from './routes/journey'
import medicineRoutes from './routes/medicines'
import nearbyRoutes from './routes/nearby'
import notificationRoutes from './routes/notifications'
import profileRoutes from './routes/profile'
import schemeRoutes from './routes/schemes'
import symptomRoutes from './routes/symptoms'
import wellnessRoutes from './routes/wellness'
import whatsappRoutes from './routes/whatsapp'
import { isWhatsAppConfigured } from './services/whatsapp'
import { isFirebaseAdminConfigured } from './services/firebaseAdmin'

export function createApp() {
  const app = express()
  app.set('trust proxy', 1)

  const allowedOrigins = Array.from(
    new Set(
      [
        env.FRONTEND_URL,
        process.env.RENDER_EXTERNAL_URL || '',
        'https://localhost',
        'http://localhost',
        'capacitor://localhost',
        'ionic://localhost',
        'http://10.0.2.2:3000',
      ]
        .flatMap((v) => v.split(','))
        .map((v) => v.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    ),
  )

  const localOrMobileOriginRe =
    /^(https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?|(capacitor|ionic):\/\/localhost)$/i

  app.use(
    helmet({
      contentSecurityPolicy: false, // Handled by Next.js / browser Maps scripts
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  )
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true)
        const normalized = origin.trim().replace(/\/+$/, '')
        if (allowedOrigins.includes(normalized) || localOrMobileOriginRe.test(normalized)) {
          return callback(null, true)
        }
        return callback(new Error(`CORS origin not permitted: ${origin}`))
      },
      credentials: true,
    }),
  )
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        ;(req as unknown as { rawBody?: Buffer }).rawBody = buf
      },
    }),
  )
  app.use(cookieParser())
  app.use('/api', apiRateLimiter)

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'healix-api',
      port: env.PORT,
      uptimeSeconds: Math.round(process.uptime()),
      dbConnected: isDbConnected(),
      geminiConfigured: Boolean(env.GEMINI_API_KEY),
      mapsConfigured: Boolean(env.GOOGLE_MAPS_SERVER_API_KEY),
      whatsappConfigured: isWhatsAppConfigured(),
      firebaseConfigured: isFirebaseAdminConfigured(),
      youtubeConfigured: Boolean(env.YOUTUBE_API_KEY),
      timestamp: new Date().toISOString(),
    })
  })

  app.use('/api/doctor-portal', doctorPortalRoutes)
  app.use('/api/admin-portal', adminPortalRoutes)
  app.use('/api/auth', authRoutes)
  app.use('/api/profile', profileRoutes)
  app.use('/api/assistant', assistantRoutes)
  app.use('/api/diet', dietRoutes)
  app.use('/api/medicines', medicineRoutes)
  app.use('/api/doctors', doctorRoutes)
  app.use('/api/schemes', schemeRoutes)
  app.use('/api/symptoms', symptomRoutes)
  app.use('/api/nearby', nearbyRoutes)
  app.use('/api/journey', journeyRoutes)
  app.use('/api/notifications', notificationRoutes)
  app.use('/api/wellness', wellnessRoutes)
  app.use('/api/whatsapp', whatsappRoutes)
  app.use('/api/i18n', i18nRoutes)

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' })
  })

  app.use(errorHandler)
  return app
}
