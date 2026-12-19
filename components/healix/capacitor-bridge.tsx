'use client'

import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Network } from '@capacitor/network'
import { SplashScreen } from '@capacitor/splash-screen'
import { StatusBar, Style } from '@capacitor/status-bar'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { ensureNativeApiBaseResolved } from '@/lib/api'

export function CapacitorBridge() {
  useEffect(() => {
    if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return

    document.documentElement.classList.add('capacitor-native')
    void ensureNativeApiBaseResolved()

    // Configure native status bar cleanly to match HEALIX ivory background
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {})
    StatusBar.setStyle({ style: Style.Light }).catch(() => {})
    StatusBar.setBackgroundColor({ color: '#FAF9F6' }).catch(() => {})

    // Hide splash once React shell mounts
    SplashScreen.hide().catch(() => {})

    let backSub: { remove: () => Promise<void> } | null = null
    let netSub: { remove: () => Promise<void> } | null = null
    let appStateSub: { remove: () => Promise<void> } | null = null

    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void ensureNativeApiBaseResolved({ force: true })
      }
    })
      .then((handle) => {
        appStateSub = handle
      })
      .catch(() => {})

    App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack && window.history.length > 1) {
        window.history.back()
      } else {
        App.exitApp()
      }
    })
      .then((handle) => {
        backSub = handle
      })
      .catch(() => {})

    Network.getStatus()
      .then((st) => {
        if (!st.connected) {
          toast.warning('You appear to be offline. Some AI and clinic features require an internet connection.')
        }
      })
      .catch(() => {})

    Network.addListener('networkStatusChange', (st) => {
      if (!st.connected) {
        toast.warning('Internet connection lost.')
      } else {
        toast.success('Back online')
        void ensureNativeApiBaseResolved({ force: true })
      }
    })
      .then((handle) => {
        netSub = handle
      })
      .catch(() => {})

    return () => {
      void backSub?.remove()
      void netSub?.remove()
      void appStateSub?.remove()
    }
  }, [])

  return null
}
