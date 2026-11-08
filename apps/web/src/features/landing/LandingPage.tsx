import { Hero } from './Hero'
import { FeatureGrid } from './FeatureGrid'
import { HowItWorks } from './HowItWorks'
import { AboutSection, CtaBand } from './AboutSection'

export function LandingPage() {
  return (
    <>
      <Hero />
      <FeatureGrid />
      <HowItWorks />
      <AboutSection />
      <CtaBand />
    </>
  )
}
