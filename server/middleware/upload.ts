import crypto from 'crypto'
import fs from 'fs'
import multer from 'multer'
import path from 'path'
import { env } from '../config/env'

if (!fs.existsSync(env.UPLOAD_DIR)) {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true })
}

const ALLOWED_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'])
const ALLOWED_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg'])

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, env.UPLOAD_DIR)
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase()
    const safeExt = ALLOWED_EXT.has(ext) ? ext : '.bin'
    cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`)
  },
})

export const uploadMedicalDocument = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
    files: 1,
  },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase()
    if (!ALLOWED_MIME.has(file.mimetype.toLowerCase()) || !ALLOWED_EXT.has(ext)) {
      cb(new Error('Only PDF, PNG, and JPG files up to 10 MB are allowed.'))
      return
    }
    cb(null, true)
  },
})

export function validateUploadedBinary(filePath: string, mimeType: string): { ok: boolean; error?: string } {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile() || stat.size < 64) {
      fs.unlinkSync(filePath)
      return { ok: false, error: 'Uploaded file appears empty or unreadable.' }
    }
    const fd = fs.openSync(filePath, 'r')
    const head = Buffer.alloc(8)
    fs.readSync(fd, head, 0, 8, 0)
    fs.closeSync(fd)

    if (mimeType === 'application/pdf') {
      if (head.subarray(0, 4).toString('ascii') !== '%PDF') {
        fs.unlinkSync(filePath)
        return { ok: false, error: 'File does not look like a valid PDF document.' }
      }
    } else if (mimeType === 'image/png') {
      if (!(head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)) {
        fs.unlinkSync(filePath)
        return { ok: false, error: 'File does not look like a valid PNG image.' }
      }
    } else if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      if (!(head[0] === 0xff && head[1] === 0xd8)) {
        fs.unlinkSync(filePath)
        return { ok: false, error: 'File does not look like a valid JPG image.' }
      }
    }
    return { ok: true }
  } catch {
    return { ok: false, error: 'Unable to read uploaded file.' }
  }
}

export async function extractDocumentText(filePath: string, mimeType: string): Promise<string> {
  if (mimeType === 'application/pdf') {
    try {
      const buffer = fs.readFileSync(filePath)
      const pdfParseMod = await import('pdf-parse')
      const pdfParse = (pdfParseMod as unknown as { default?: (b: Buffer) => Promise<{ text: string }> }).default ??
        (pdfParseMod as unknown as (b: Buffer) => Promise<{ text: string }>)
      if (typeof pdfParse === 'function') {
        const parsed = await pdfParse(buffer)
        return (parsed?.text || '').trim().slice(0, 15000)
      }
      return ''
    } catch {
      return ''
    }
  }
  return ''
}
