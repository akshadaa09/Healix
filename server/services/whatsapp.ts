import crypto from 'crypto'
import { env } from '../config/env'
import { UserProfile } from '../models/UserProfile'
import { WhatsAppMessageLog } from '../models/WhatsAppLog'

export function isWhatsAppConfigured(): boolean {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID)
}

export function normalizePhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `91${digits}`
  return digits
}

export function isValidWhatsAppPhone(raw: string): boolean {
  const digits = normalizePhoneNumber(raw)
  return digits.length >= 10 && digits.length <= 15
}

export function verifyWebhookSignature(rawBody: Buffer | string, signatureHeader?: string): boolean {
  if (!env.WHATSAPP_APP_SECRET) return false
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false
  const expectedHex = crypto
    .createHmac('sha256', env.WHATSAPP_APP_SECRET)
    .update(rawBody)
    .digest('hex')
  const receivedHex = signatureHeader.slice(7).trim()
  if (expectedHex.length !== receivedHex.length) return false
  return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(receivedHex, 'hex'))
}

function interpretMetaError(code: string | number | undefined, msg: string): string {
  const c = String(code || '')
  if (c === '190') {
    return 'WhatsApp access token has expired or is invalid. Generate a new permanent/system-user token in Meta Developer Console.'
  }
  if (c === '200') {
    return 'WhatsApp API access was blocked by Meta (OAuth code 200). Check Meta App permissions (whatsapp_business_messaging), business verification, and token status in Meta Developer Console.'
  }
  if (c === '131030') {
    return 'Recipient phone number is not in the Meta Sandbox allowed test recipients list.'
  }
  if (c === '131047' || c === '131026') {
    return 'Cannot send free-form text outside the 24-hour customer service window. Use an approved WhatsApp template message instead.'
  }
  if (c === '132000' || c === '132001') {
    return 'Requested WhatsApp template does not exist or has not been approved yet.'
  }
  return msg || 'WhatsApp Cloud API request failed.'
}

export interface SendWhatsAppResult {
  sent: boolean
  status: 'sent' | 'failed' | 'skipped'
  metaMessageId?: string
  errorCode?: string
  error?: string
}

export async function sendWhatsAppMessage(params: {
  userId?: string
  toPhone: string
  category: 'appointment' | 'medicine_reminder' | 'test' | 'other'
  text?: string
  templateName?: string
  templateLanguage?: string
  dedupeKey?: string
}): Promise<SendWhatsAppResult> {
  if (!isWhatsAppConfigured()) {
    return {
      sent: false,
      status: 'skipped',
      error: 'WhatsApp Cloud API credentials are not configured on the server.',
    }
  }

  const normalizedPhone = normalizePhoneNumber(params.toPhone)
  if (!isValidWhatsAppPhone(normalizedPhone)) {
    return { sent: false, status: 'failed', error: 'Invalid WhatsApp phone number format.' }
  }

  if (params.dedupeKey) {
    const existing = await WhatsAppMessageLog.findOne({ dedupeKey: params.dedupeKey }).lean()
    if (existing && existing.status !== 'failed') {
      return { sent: true, status: 'sent', metaMessageId: existing.metaMessageId }
    }
  }

  const useTemplate = Boolean(params.templateName)
  const payload = useTemplate
    ? {
        messaging_product: 'whatsapp',
        to: normalizedPhone,
        type: 'template',
        template: {
          name: params.templateName,
          language: { code: params.templateLanguage || 'en_US' },
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedPhone,
        type: 'text',
        text: { preview_url: false, body: (params.text || '').slice(0, 4000) },
      }

  const preview = useTemplate
    ? `[Template: ${params.templateName}]`
    : (params.text || '').slice(0, 300)

  try {
    const resp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    )

    const body = (await resp.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>
      error?: { code?: number; message?: string; error_data?: { details?: string } }
    }

    if (!resp.ok || !body.messages?.[0]?.id) {
      const code = body.error?.code ? String(body.error.code) : String(resp.status)
      const friendly = interpretMetaError(
        code,
        body.error?.error_data?.details || body.error?.message || `HTTP ${resp.status}`,
      )

      await WhatsAppMessageLog.create({
        userId: params.userId,
        toPhone: normalizedPhone,
        category: params.category,
        messageType: useTemplate ? 'template' : 'text',
        messagePreview: preview,
        status: 'failed',
        errorCode: code,
        errorMessage: friendly.slice(0, 480),
        ...(params.dedupeKey ? { dedupeKey: `${params.dedupeKey}-fail-${Date.now()}` } : {}),
      }).catch(() => {})

      return { sent: false, status: 'failed', errorCode: code, error: friendly }
    }

    const metaMessageId = body.messages[0].id
    await WhatsAppMessageLog.create({
      userId: params.userId,
      toPhone: normalizedPhone,
      category: params.category,
      messageType: useTemplate ? 'template' : 'text',
      messagePreview: preview,
      status: 'sent',
      metaMessageId,
      ...(params.dedupeKey ? { dedupeKey: params.dedupeKey } : {}),
    }).catch(() => {})

    return { sent: true, status: 'sent', metaMessageId }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error calling WhatsApp Cloud API.'
    await WhatsAppMessageLog.create({
      userId: params.userId,
      toPhone: normalizedPhone,
      category: params.category,
      messageType: useTemplate ? 'template' : 'text',
      messagePreview: preview,
      status: 'failed',
      errorCode: 'NETWORK_ERROR',
      errorMessage: message.slice(0, 480),
    }).catch(() => {})
    return { sent: false, status: 'failed', errorCode: 'NETWORK_ERROR', error: message }
  }
}

export async function sendAppointmentConfirmationWhatsApp(params: {
  userId: string
  doctorName: string
  hospital: string
  date: string
  time: string
  mode: string
  referenceCode: string
  status: string
}): Promise<SendWhatsAppResult | null> {
  const profile = await UserProfile.findOne({ userId: params.userId }).lean()
  if (!profile?.whatsapp?.optIn || !profile.whatsapp.notifyAppointments || !profile.whatsapp.phone) {
    return null
  }

  const text = [
    `Healix Appointment Update (${params.referenceCode})`,
    `Status: ${params.status.toUpperCase()}`,
    `Doctor: ${params.doctorName}`,
    `Clinic: ${params.hospital}`,
    `When: ${params.date} at ${params.time} (${params.mode})`,
    `Reply STOP to pause WhatsApp alerts.`,
  ].join('\n')

  return sendWhatsAppMessage({
    userId: params.userId,
    toPhone: profile.whatsapp.phone,
    category: 'appointment',
    text,
    dedupeKey: `wa-appt-${params.referenceCode}-${params.status}-${params.date}-${params.time}`,
  })
}

export async function sendMedicineReminderWhatsApp(params: {
  userId: string
  medicineId: string
  medicineName: string
  dosage: string
  instructions?: string
  date: string
  time: string
}): Promise<SendWhatsAppResult | null> {
  const profile = await UserProfile.findOne({ userId: params.userId }).lean()
  if (!profile?.whatsapp?.optIn || !profile.whatsapp.notifyMedicines || !profile.whatsapp.phone) {
    return null
  }

  const text = [
    `Healix Medicine Reminder`,
    `Time: ${params.time}`,
    `Medicine: ${params.medicineName} (${params.dosage})`,
    params.instructions ? `Note: ${params.instructions}` : '',
    `Reply STOP to pause WhatsApp alerts.`,
  ]
    .filter(Boolean)
    .join('\n')

  return sendWhatsAppMessage({
    userId: params.userId,
    toPhone: profile.whatsapp.phone,
    category: 'medicine_reminder',
    text,
    dedupeKey: `wa-med-${params.userId}-${params.medicineId}-${params.date}-${params.time}`,
  })
}
