import type { Metadata, Viewport } from 'next'
import { DM_Serif_Display, Inter, Noto_Sans_Devanagari } from 'next/font/google'
import { Toaster } from 'sonner'
import { CapacitorBridge } from '@/components/healix/capacitor-bridge'
import { AppProvider } from '@/lib/store'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-devanagari',
  display: 'swap',
})
const dmSerif = DM_Serif_Display({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-dm-serif',
  display: 'swap',
})

export const metadata: Metadata = {
  title: {
    default: 'HEALIX — Healthcare that understands you',
    template: '%s · HEALIX',
  },
  description:
    'HEALIX is a personal AI healthcare companion: wellness tracking, medicine reminders, diet plans, doctors, government schemes and nearby care in one calm place.',
  icons: {
    icon: [{ url: '/icon.svg?v=healix', type: 'image/svg+xml' }],
    shortcut: '/icon.svg?v=healix',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#FAF9F6',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${notoDevanagari.variable} ${dmSerif.variable} bg-background`}>
      <body className="font-sans antialiased">
        <AppProvider>{children}</AppProvider>
        <CapacitorBridge />
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: '!bg-card !text-card-foreground !border-border !rounded-2xl !font-sans',
              description: '!text-muted-foreground',
            },
          }}
        />
      </body>
    </html>
  )
}
