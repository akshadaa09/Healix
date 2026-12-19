import crypto from 'crypto'
import { GoogleGenAI } from '@google/genai'
import { env } from '../config/env'
import { TranslationCache } from '../models/TranslationCache'
import { LANGUAGE_NAMES } from './gemini'

const memDynamicCache = new Map<string, string>()

const encodeMapKey = (k: string) => k.replace(/\./g, '::').replace(/\$/g, '__DOL__')
const decodeMapKey = (k: string) => k.replace(/::/g, '.').replace(/__DOL__/g, '$')

function getClientOrNull(): GoogleGenAI | null {
  if (!env.GEMINI_API_KEY) return null
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { timeout: 25000 } })
}

async function translateChunk(lang: string, entries: Record<string, string>): Promise<Record<string, string>> {
  const ai = getClientOrNull()
  if (!ai) return {}

  const targetName = LANGUAGE_NAMES[lang] || lang
  const prompt = `Translate EVERY string value in the following JSON object from English into ${targetName}.
CRITICAL RULES:
- Return ONLY a valid JSON object with the EXACT same keys.
- Translate naturally into everyday, warm, respectful healthcare language in the standard script of ${targetName}.
- Keep the brand word "Healix" and numbers/units ("112", "108", "AI", "kcal", "mg", "cm", "kg") intact or clear.
- Never omit keys or leave English sentences untranslated.

JSON:
${JSON.stringify(entries)}`

  const models = Array.from(
    new Set(['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', env.GEMINI_MODEL, 'gemini-3.5-flash']),
  ).filter(Boolean)
  for (const model of models) {
    try {
      const resp = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
          maxOutputTokens: 4000,
        },
      })
      const raw = (resp.text || '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim()
      const start = raw.indexOf('{')
      const end = raw.lastIndexOf('}')
      if (start !== -1 && end > start) {
        const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
        const out: Record<string, string> = {}
        for (const k of Object.keys(entries)) {
          const val = parsed[k]
          if (typeof val === 'string' && val.trim()) out[k] = val.trim()
        }
        if (Object.keys(out).length > 0) return out
      }
    } catch (err) {
      console.warn('[i18n translateChunk]', model, err instanceof Error ? err.message : err)
    }
  }
  return {}
}

export async function getOrTranslateBundle(lang: string, baseEntries: Record<string, string>): Promise<Record<string, string>> {
  if (!lang || lang === 'en') return {}

  let cacheDoc = await TranslationCache.findOne({ lang })
  const existing: Record<string, string> = {}
  if (cacheDoc?.entries) {
    for (const [k, v] of cacheDoc.entries.entries()) {
      existing[decodeMapKey(k)] = v
    }
  }

  const missing: Record<string, string> = {}
  for (const [key, englishVal] of Object.entries(baseEntries)) {
    if (!existing[key] && typeof englishVal === 'string' && englishVal.trim()) {
      missing[key] = englishVal
    }
  }

  const missingKeys = Object.keys(missing)
  if (missingKeys.length > 0 && getClientOrNull()) {
    // Translate in clean 25-key chunks with limited concurrency so full bundles complete fast without timeouts
    const chunks: Array<Record<string, string>> = []
    for (let i = 0; i < missingKeys.length; i += 25) {
      const slice: Record<string, string> = {}
      for (const k of missingKeys.slice(i, i + 25)) slice[k] = missing[k]
      chunks.push(slice)
    }
    const CONCURRENCY = 3
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      const batch = chunks.slice(i, i + CONCURRENCY)
      const results = await Promise.all(batch.map((slice) => translateChunk(lang, slice)))
      for (const translated of results) {
        Object.assign(existing, translated)
      }
    }

    if (!cacheDoc) {
      cacheDoc = new TranslationCache({ lang, entries: new Map() })
    }
    for (const [k, v] of Object.entries(existing)) {
      cacheDoc.entries.set(encodeMapKey(k), v)
    }
    await cacheDoc.save()
  }

  return existing
}

export async function translateDynamicStrings(lang: string, texts: string[]): Promise<Record<string, string>> {
  if (!lang || lang === 'en' || texts.length === 0) return {}

  const unique = Array.from(new Set(texts.map((t) => t.trim()).filter(Boolean))).slice(0, 30)
  const result: Record<string, string> = {}
  const toTranslate: Record<string, string> = {}

  const cacheDoc = await TranslationCache.findOne({ lang })
  for (const text of unique) {
    const hashKey = `dyn_${crypto.createHash('sha1').update(text).digest('hex').slice(0, 12)}`
    const memHit = memDynamicCache.get(`${lang}:${hashKey}`)
    const dbHit = cacheDoc?.entries?.get(hashKey)
    if (memHit) {
      result[text] = memHit
    } else if (dbHit) {
      result[text] = dbHit
      memDynamicCache.set(`${lang}:${hashKey}`, dbHit)
    } else {
      toTranslate[hashKey] = text
    }
  }

  const missingKeys = Object.keys(toTranslate)
  if (missingKeys.length > 0 && getClientOrNull()) {
    const translated = await translateChunk(lang, toTranslate)
    const doc = cacheDoc || new TranslationCache({ lang, entries: new Map() })
    let changed = false
    for (const hk of missingKeys) {
      const orig = toTranslate[hk]
      const tr = translated[hk]
      if (tr) {
        result[orig] = tr
        memDynamicCache.set(`${lang}:${hk}`, tr)
        doc.entries.set(hk, tr)
        changed = true
      }
    }
    if (changed) await doc.save()
  }

  return result
}
