import { Hero } from '@/components/landing/hero'
import { LandingHeader } from '@/components/landing/landing-header'
import { NativeHomeGate } from '@/components/landing/native-home-gate'
import {
  AiShowcase,
  FinalCta,
  Footer,
  GamificationPreview,
  ModulesPreview,
  TrustSection,
} from '@/components/landing/sections'

export default function HomePage() {
  return (
    <NativeHomeGate>
      <LandingHeader />
      <main>
        <Hero />
        <ModulesPreview />
        <AiShowcase />
        <GamificationPreview />
        <TrustSection />
        <FinalCta />
      </main>
      <Footer />
    </NativeHomeGate>
  )
}
