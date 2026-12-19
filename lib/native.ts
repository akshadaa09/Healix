'use client'

import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Medicine, ReminderSettings } from './health'
import { validateLatLng } from './validation'

export type NativePosition = {
  lat: number
  lng: number
  accuracy?: number
  timestamp: number
}

export async function getCurrentPositionUnified(opts?: {
  enableHighAccuracy?: boolean
  timeout?: number
}): Promise<NativePosition> {
  const highAcc = opts?.enableHighAccuracy ?? true
  const timeout = opts?.timeout ?? 10000

  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const perms = await Geolocation.checkPermissions()
    if (perms.location === 'denied' || perms.coarseLocation === 'denied') {
      const req = await Geolocation.requestPermissions({ permissions: ['location'] })
      if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
        throw new Error('PERMISSION_DENIED')
      }
    } else if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
      const req = await Geolocation.requestPermissions({ permissions: ['location'] })
      if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
        throw new Error('PERMISSION_DENIED')
      }
    }

    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout })
    const coordCheck = validateLatLng(pos.coords.latitude, pos.coords.longitude)
    if (!coordCheck.ok) throw new Error('POSITION_UNAVAILABLE')
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      timestamp: pos.timestamp || Date.now(),
    }
  }

  if (typeof window === 'undefined' || !('geolocation' in navigator)) {
    throw new Error('GEOLOCATION_UNSUPPORTED')
  }

  return new Promise<NativePosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coordCheck = validateLatLng(pos.coords.latitude, pos.coords.longitude)
        if (!coordCheck.ok) {
          reject(new Error('POSITION_UNAVAILABLE'))
          return
        }
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
        })
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) reject(new Error('PERMISSION_DENIED'))
        else reject(new Error('POSITION_UNAVAILABLE'))
      },
      { enableHighAccuracy: highAcc, timeout, maximumAge: 120000 },
    )
  })
}

export async function capturePhotoAsFileUnified(
  filename = 'healix-capture.jpg',
  sourceMode: 'prompt' | 'camera' | 'photos' = 'prompt',
): Promise<{
  file: File
  dataUrl: string
}> {
  const perms = await Camera.checkPermissions()
  if (perms.camera !== 'granted' || perms.photos !== 'granted') {
    const req = await Camera.requestPermissions({ permissions: ['camera', 'photos'] })
    if (req.camera === 'denied' && req.photos === 'denied') {
      throw new Error('Camera and photo permissions were denied.')
    }
  }

  const cameraSource =
    sourceMode === 'camera'
      ? CameraSource.Camera
      : sourceMode === 'photos'
        ? CameraSource.Photos
        : CameraSource.Prompt

  const photo = await Camera.getPhoto({
    quality: 88,
    allowEditing: false,
    resultType: CameraResultType.Base64,
    source: cameraSource,
  })

  if (!photo.base64String) {
    throw new Error('No photo captured.')
  }

  const mime = photo.format === 'png' ? 'image/png' : 'image/jpeg'
  const byteChars = atob(photo.base64String)
  const byteArr = new Uint8Array(byteChars.length)
  for (let i = 0; i < byteChars.length; i++) {
    byteArr[i] = byteChars.charCodeAt(i)
  }
  const blob = new Blob([byteArr], { type: mime })
  const file = new File([blob], filename.replace(/\.\w+$/, `.${photo.format || 'jpg'}`), { type: mime })
  const dataUrl = `data:${mime};base64,${photo.base64String}`
  return { file, dataUrl }
}

export async function requestNotificationPermissionUnified(): Promise<boolean> {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const curr = await LocalNotifications.checkPermissions()
    if (curr.display === 'granted') return true
    const req = await LocalNotifications.requestPermissions()
    return req.display === 'granted'
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') return true
    if (Notification.permission === 'denied') return false
    const perm = await Notification.requestPermission()
    return perm === 'granted'
  }
  return false
}

export async function syncNativeLocalReminders(params: {
  medicines: Medicine[]
  reminderSettings?: ReminderSettings
  bedtime?: string
  wakeTime?: string
}): Promise<void> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return

  try {
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return

    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications })
    }

    const toSchedule: Array<{
      id: number
      title: string
      body: string
      schedule: { on?: { hour: number; minute: number }; every?: 'day'; repeats?: boolean }
    }> = []
    let nextId = 100

    const todayStr = (() => {
      const n = new Date()
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
    })()

    const rs = params.reminderSettings || {}
    if (rs.medicineAlarmEnabled !== false) {
      for (const m of params.medicines) {
        if (!m.remindersEnabled) continue
        if (m.startDate > todayStr) continue
        if (m.endDate && m.endDate < todayStr) continue
        for (const t of m.times || []) {
          const [h, min] = t.split(':').map(Number)
          if (Number.isNaN(h) || Number.isNaN(min)) continue
          toSchedule.push({
            id: nextId++,
            title: `Medicine reminder: ${m.name}`,
            body: `${m.dosage}${m.instructions ? ` · ${m.instructions}` : ''}`,
            schedule: { on: { hour: h, minute: min }, repeats: true, every: 'day' },
          })
        }
      }
    }

    if (rs.sleepBedtimeEnabled && params.bedtime) {
      const [h, min] = params.bedtime.split(':').map(Number)
      if (!Number.isNaN(h) && !Number.isNaN(min)) {
        toSchedule.push({
          id: nextId++,
          title: 'Bedtime sleep reminder',
          body: 'Time to wind down and prepare for restful sleep.',
          schedule: { on: { hour: h, minute: min }, repeats: true, every: 'day' },
        })
      }
    }

    if (rs.sleepWakeEnabled && params.wakeTime) {
      const [h, min] = params.wakeTime.split(':').map(Number)
      if (!Number.isNaN(h) && !Number.isNaN(min)) {
        toSchedule.push({
          id: nextId++,
          title: 'Early wake-up alarm',
          body: 'Good morning! Start your day hydrated and active.',
          schedule: { on: { hour: h, minute: min }, repeats: true, every: 'day' },
        })
      }
    }

    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({ notifications: toSchedule.slice(0, 48) })
    }
  } catch {
    // Non-blocking on unsupported WebViews
  }
}
