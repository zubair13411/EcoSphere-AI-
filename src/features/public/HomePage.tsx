import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useTransform, AnimatePresence, useReducedMotion } from 'motion/react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { PublicShell } from '../../components/layout';
import { MagneticButton, RevealBlock, SectionNavRail, type SectionChapter } from '../../components/motion';
import { EcoTreeCanvas } from './three/EcoTreeCanvas';

const CHAPTERS: SectionChapter[] = [
  { id: 'biosphere', index: '01', label: 'Biosphere', tone: 'dark' },
  { id: 'workflow', index: '02', label: 'Workflow', tone: 'light' },
  { id: 'capabilities', index: '03', label: 'Modules', tone: 'light' },
  { id: 'atlas', index: '04', label: 'Atlas', tone: 'dark' },
];

interface WorkflowStep {
  num: string;
  title: string;
  detail: string;
  to: string;
  cta: string;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    num: '01',
    title: 'Observe',
    detail:
      'Capture field reports, sensor feeds, and satellite indices with immutable coordinates and origin stamps.',
    to: '/explore',
    cta: 'Open spatial atlas',
  },
  {
    num: '02',
    title: 'Verify',
    detail:
      'Structured peer review checks evidence completeness and provenance clarity before observations inform policy.',
    to: '/how-it-works',
    cta: 'Inspect protocol',
  },
  {
    num: '03',
    title: 'Model',
    detail:
      'Run urban hydrology digital twins, BACI statistical assessments, and repeatable deployment blueprints.',
    to: '/app/modeling/digital-twin',
    cta: 'Launch digital twin',
  },
  {
    num: '04',
    title: 'Act',
    detail:
      'Track interventions from proposal through field verification with open audit history for every community.',
    to: '/impact',
    cta: 'Review impact log',
  },
];

interface CapabilityItem {
  id: string;
  num: string;
  title: string;
  domain: string;
  summary: string;
  specs: string[];
  to: string;
}

const CAPABILITIES: CapabilityItem[] = [
  {
    id: 'spatial',
    num: '01',
    title: 'Geospatial Atlas',
    domain: 'Live Layers',
    summary:
      'Multi-domain map connecting water, air, soil, waste, tree canopy, and noise observations with instant filtering and explicit demo provenance.',
    specs: ['GeoJSON API', '6 Environmental Domains', 'Station & Report Filtering'],
    to: '/explore',
  },
  {
    id: 'water',
    num: '02',
    title: 'Water Quality Engine',
    domain: 'Monitoring',
    summary:
      'Track turbidity, pH, dissolved oxygen, and sampling station series with threshold alerts and historical comparisons.',
    specs: ['Time-Series Ledger', 'Origin Tagging', 'CSV & JSON Export'],
    to: '/app/monitoring/water',
  },
  {
    id: 'air',
    num: '03',
    title: 'Air & Atmospheric Hub',
    domain: 'Monitoring',
    summary:
      'Inspect particulate readings, site comparisons, and regional exposure context across community and reference stations.',
    specs: ['PM2.5 / PM10', 'Station Metadata', 'Anomaly Flags'],
    to: '/app/monitoring/air',
  },
  {
    id: 'twin',
    num: '04',
    title: 'Hydrology Digital Twin',
    domain: 'Simulation',
    summary:
      'EPA SWMM-backed drainage and surcharge scenario engine comparing baseline catchments against detention interventions.',
    specs: ['EPA SWMM 5.2', 'Scenario Comparison', 'Node Flood Depths'],
    to: '/app/modeling/digital-twin',
  },
  {
    id: 'baci',
    num: '05',
    title: 'BACI Impact Analysis',
    domain: 'Statistics',
    summary:
      'Before-After Control-Impact scientific evaluation separating real intervention effects from seasonal drift.',
    specs: ['Paired Controls', 'Confidence Intervals', 'Reproducible Runs'],
    to: '/app/impact/baci',
  },
  {
    id: 'blueprints',
    num: '06',
    title: 'Blueprint Generator',
    domain: 'Architecture',
    summary:
      'Generate structured, downloadable Python engineering blueprints tailored to monitored sites and intervention parameters.',
    specs: ['Python 3.11 Engine', 'Validated Schemas', 'Exportable Specs'],
    to: '/app/deployment-blueprints',
  },
];

export const HomePage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const reduced = useReducedMotion();
  const heroTrackRef = useRef<HTMLDivElement>(null);
  const explodeProgressRef = useRef(0);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const [heroStage, setHeroStage] = useState<0 | 1 | 2 | 3>(0);
  const [activeCapabilityId, setActiveCapabilityId] = useState<string>(CAPABILITIES[0].id);

  // Scroll-driven hero progress: 0 (intact tree) -> 1 (fully expanded botanical layers)
  const { scrollYProgress } = useScroll({
    target: heroTrackRef,
    offset: ['start start', 'end end'],
  });

  // Parallax headline strictly BEHIND the 3D EcoSphere tree
  const headlineX = useTransform(scrollYProgress, [0, 1], ['0%', '-12%']);
  const headlineY = useTransform(scrollYProgress, [0, 1], ['0%', '18%']);
  const headlineOpacity = useTransform(scrollYProgress, [0, 0.72, 1], [1, 0.34, 0.1]);

  // Progress line scaleY
  const railScaleY = useTransform(scrollYProgress, [0, 1], [0, 1]);

  useEffect(() => {
    let lastPct = -1;
    let lastStage: 0 | 1 | 2 | 3 = 0;
    const unsubscribe = scrollYProgress.on('change', (v) => {
      const clamped = Math.max(0, Math.min(1, v));
      explodeProgressRef.current = clamped;
      const pct = Math.round(clamped * 100);
      // Direct DOM update avoids full HomePage React re-render on every scroll tick
      if (readoutRef.current && pct !== lastPct) {
        lastPct = pct;
        readoutRef.current.textContent = pct < 5 ? 'Intact' : `Expanded ${pct}%`;
      }
      const nextStage: 0 | 1 | 2 | 3 =
        pct < 24 ? 0 : pct < 55 ? 1 : pct < 82 ? 2 : 3;
      if (nextStage !== lastStage) {
        lastStage = nextStage;
        setHeroStage(nextStage);
      }
    });
    return () => unsubscribe();
  }, [scrollYProgress]);

  const activeCapability =
    CAPABILITIES.find((c) => c.id === activeCapabilityId) ?? CAPABILITIES[0];

  return (
    <PublicShell headerVariant="overHero" fullBleed>
      <SectionNavRail chapters={CHAPTERS} />

      {/* =====================================================================
          01. HERO — Sticky Scroll-Driven Exploded 3D EcoSphere Tree Stage
          Single shouting headline BEHIND the living tree. Asymmetric left edge.
          Zero purple. Zero clutter. Scroll to unfold every botanical layer.
          ===================================================================== */}
      <section
        id="biosphere"
        ref={heroTrackRef}
        aria-label="Interactive EcoSphere living canopy showcase"
        className="surface-dark relative h-[280vh] bg-[#0A0A0B] text-[#F4F4F2]"
      >
        <div className="sticky top-0 h-screen w-full overflow-hidden">
          {/* Layer 0: Subtle architectural monochrome vignette */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_46%,rgba(255,255,255,0.085),rgba(10,10,11,0)_56%)]"
          />

          {/* Layer 1 (z-0): SINGLE HUGE HEADLINE — passes BEHIND the 3D tree */}
          <motion.div
            aria-hidden="true"
            style={
              reduced
                ? undefined
                : { x: headlineX, y: headlineY, opacity: headlineOpacity }
            }
            className="pointer-events-none absolute inset-x-0 top-[18%] md:top-[20%] z-0 max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 will-change-transform"
          >
            <span className="block font-display font-bold uppercase tracking-[-0.055em] leading-[0.84] whitespace-nowrap select-none text-[clamp(4rem,13.6vw,13.2rem)] text-[#E6E6E2]/[0.92]">
              OBSERVE
            </span>
          </motion.div>

          {/* Accessible H1 mirrored cleanly on left edge */}
          <h1 className="sr-only">Observe — EcoSphere AI living environmental intelligence</h1>

          {/* Layer 2 (z-10): Procedural 3D EcoSphere Tree — unfolds gracefully on scroll */}
          <div className="absolute inset-0 z-10 pointer-events-none">
            <EcoTreeCanvas
              explodeProgressRef={explodeProgressRef}
              className="w-full h-full"
            />
          </div>

          {/* Mobile bottom dark scrim so foreground copy stays crystal sharp below the tree */}
          <div
            aria-hidden="true"
            className="pointer-events-none md:hidden absolute inset-x-0 bottom-0 h-[52%] z-[15] bg-gradient-to-t from-[#0A0A0B] via-[#0A0A0B]/92 to-transparent"
          />

          {/* Layer 3 (z-20): Single Left-Edge Editorial Spine — Zero Centered Elements */}
          <div className="relative z-20 h-full max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 flex flex-col justify-between pt-24 md:pt-28 pb-10 md:pb-12 pointer-events-none">
            {/* Top-left quiet index cue */}
            <div className="flex items-center gap-4">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#9A9DA4]">
                01 / Biosphere Core
              </span>
              <span className="h-[1px] w-10 bg-white/25" aria-hidden="true" />
              <span
                ref={readoutRef}
                className="font-mono text-[11px] tabular-nums tracking-[0.12em] text-[#D4D6DC]"
              >
                Intact
              </span>
            </div>

            {/* Middle-left dynamic botanical layer callouts (mutually exclusive — zero overlap!) */}
            <div className="relative flex-1 flex items-end md:items-end pb-8 md:pb-14">
              <AnimatePresence mode="wait" initial={false}>
                {heroStage === 0 && (
                  <motion.div
                    key="stage-0"
                    initial={reduced ? undefined : { opacity: 0, y: 12 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -12 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-auto max-w-[34ch] space-y-5"
                  >
                    <p className="type-body-l text-[#D0D3D8] leading-[1.5]">
                      Environmental intelligence rooted in living ecosystems. Measure every
                      watershed, canopy, airshed, and intervention with transparent provenance.
                    </p>
                    <div className="flex flex-wrap items-center gap-5">
                      <MagneticButton
                        to="/explore"
                        variant="solidLight"
                        size="lg"
                        trailingIcon={<ArrowRight className="h-4 w-4" />}
                      >
                        Explore live atlas
                      </MagneticButton>
                      <Link
                        to={isAuthenticated ? '/app' : '/sign-up'}
                        className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#C8CBD1] hover:text-white transition-colors underline underline-offset-4 decoration-white/30 hover:decoration-white"
                      >
                        {isAuthenticated ? 'Enter workspace' : 'Open workspace'}
                      </Link>
                    </div>
                  </motion.div>
                )}

                {heroStage === 1 && (
                  <motion.div
                    key="stage-1"
                    initial={reduced ? undefined : { opacity: 0, y: 12 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -12 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none max-w-[28ch] space-y-2.5"
                  >
                    <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#9A9DA4]">
                      Strata 01–03
                    </span>
                    <h2 className="font-display text-[28px] md:text-[34px] font-semibold tracking-[-0.03em] leading-[1.05] text-white">
                      Root network. Soil carbon.
                    </h2>
                    <p className="type-body-s text-[#B4B6BA]">
                      Topographic soil contours, taproot, and lateral roots separate below the
                      ground plane to reveal how ecosystems anchor water and nutrients.
                    </p>
                  </motion.div>
                )}

                {heroStage === 2 && (
                  <motion.div
                    key="stage-2"
                    initial={reduced ? undefined : { opacity: 0, y: 12 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -12 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none max-w-[28ch] space-y-2.5"
                  >
                    <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#9A9DA4]">
                      Strata 04–06
                    </span>
                    <h2 className="font-display text-[28px] md:text-[34px] font-semibold tracking-[-0.03em] leading-[1.05] text-white">
                      Bark plates. Heartwood rings.
                    </h2>
                    <p className="type-body-s text-[#B4B6BA]">
                      Outer bark shells peel radially outward, exposing annual growth rings,
                      vascular transport channels, and primary structural boughs.
                    </p>
                  </motion.div>
                )}

                {heroStage === 3 && (
                  <motion.div
                    key="stage-3"
                    initial={reduced ? undefined : { opacity: 0, y: 12 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -12 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none max-w-[28ch] space-y-2.5"
                  >
                    <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#9A9DA4]">
                      Strata 07–10
                    </span>
                    <h2 className="font-display text-[28px] md:text-[34px] font-semibold tracking-[-0.03em] leading-[1.05] text-white">
                      Canopy tiers. Open airshed.
                    </h2>
                    <p className="type-body-s text-[#B4B6BA]">
                      Hundreds of sculpted leaves and drifting atmospheric particles ascend into
                      three stratified crown layers across the open sky.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Bottom-left minimal scroll cue + vertical hairline gauge */}
            <div className="flex items-center justify-between pt-4 border-t border-white/10">
              <div className="flex items-center gap-3">
                <span className="relative h-6 w-[1px] bg-white/20 overflow-hidden" aria-hidden="true">
                  <motion.span
                    style={reduced ? undefined : { scaleY: railScaleY, transformOrigin: 'top' }}
                    className="block w-full h-full bg-white will-change-transform"
                  />
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#9A9DA4]">
                  Scroll to unfold canopy
                </span>
              </div>
              <span className="font-mono text-[11px] tracking-[0.14em] text-[#8E9197] hidden sm:inline">
                EcoSphere AI · Living Canopy Study
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          02. WORKFLOW — Strict Left Edge, Generous Alabaster Negative Space
          Asymmetric 4 / 8 split — nothing centered.
          ===================================================================== */}
      <section
        id="workflow"
        className="bg-[#F4F4F2] text-[#0E0E10] py-28 md:py-40 border-b border-[#DCDCD8]"
      >
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-12">
          <RevealBlock className="lg:col-span-4 space-y-6">
            <span className="type-eyebrow text-[#5A5C61]">02 / Workflow</span>
            <h2 className="type-display-l text-[#0E0E10]">
              From field signal to accountable proof.
            </h2>
            <p className="type-body-m text-[#4A4C52] max-w-[34ch] leading-relaxed">
              Every observation stays tied to its origin. No black-box certainty, no hidden
              assumptions.
            </p>
          </RevealBlock>

          <div className="lg:col-span-8 lg:pl-12 divide-y divide-[#D4D4D0] border-t border-b border-[#D4D4D0]">
            {WORKFLOW_STEPS.map((step, i) => (
              <RevealBlock key={step.num} delay={i * 0.05}>
                <Link
                  to={step.to}
                  className="group py-9 md:py-11 flex flex-col md:flex-row md:items-baseline justify-between gap-4 transition-colors hover:bg-black/[0.018] -mx-4 px-4"
                >
                  <div className="flex items-baseline gap-6 md:gap-10">
                    <span className="font-mono text-[12px] text-[#6E7075] tabular-nums shrink-0">
                      {step.num}
                    </span>
                    <div className="space-y-2 max-w-[46ch]">
                      <h3 className="font-display text-[28px] md:text-[34px] font-semibold tracking-[-0.03em] text-[#0E0E10] transition-transform duration-300 group-hover:translate-x-1.5">
                        {step.title}
                      </h3>
                      <p className="type-body-m text-[#4A4C52]">{step.detail}</p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#3F4146] group-hover:text-[#0E0E10] whitespace-nowrap shrink-0 md:ml-6">
                    <span>{step.cta}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </Link>
              </RevealBlock>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          03. CAPABILITIES INDEX — Interactive Monochrome Directory (5 / 7 Split)
          Zero card spam, zero purple, instant animated preview transition.
          ===================================================================== */}
      <section
        id="capabilities"
        className="bg-[#FFFFFF] text-[#0E0E10] py-28 md:py-40 border-b border-[#DCDCD8]"
      >
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 space-y-16">
          <RevealBlock className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-4">
              <span className="type-eyebrow text-[#5A5C61]">03 / System Architecture</span>
              <h2 className="type-display-l text-[#0E0E10]">Six live modules. One datum.</h2>
            </div>
            <Link
              to="/app"
              className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#0E0E10] border-b border-[#0E0E10]/40 pb-1 hover:border-[#0E0E10] transition-colors whitespace-nowrap"
            >
              <span>Open full workspace</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </RevealBlock>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
            {/* Left List */}
            <div className="lg:col-span-6 divide-y divide-[#E2E2DE] border-t border-b border-[#E2E2DE]">
              {CAPABILITIES.map((cap) => {
                const active = cap.id === activeCapabilityId;
                return (
                  <button
                    key={cap.id}
                    type="button"
                    onMouseEnter={() => setActiveCapabilityId(cap.id)}
                    onFocus={() => setActiveCapabilityId(cap.id)}
                    onClick={() => setActiveCapabilityId(cap.id)}
                    aria-pressed={active}
                    className="group w-full text-left py-6 flex items-center justify-between gap-6 cursor-pointer transition-colors"
                  >
                    <div className="flex items-baseline gap-6">
                      <span
                        className={`font-mono text-[12px] tabular-nums transition-colors ${
                          active ? 'text-[#0E0E10]' : 'text-[#8C8F94]'
                        }`}
                      >
                        {cap.num}
                      </span>
                      <span
                        className={`font-display text-[22px] md:text-[26px] tracking-[-0.025em] transition-all duration-200 ${
                          active
                            ? 'text-[#0E0E10] font-semibold translate-x-2'
                            : 'text-[#6A6D72] font-medium group-hover:text-[#0E0E10]'
                        }`}
                      >
                        {cap.title}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#7A7D82] hidden sm:inline whitespace-nowrap">
                      {cap.domain}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right Asymmetric Preview Surface */}
            <div className="lg:col-span-6 lg:sticky lg:top-28">
              <div className="bg-[#0A0A0B] text-[#F4F4F2] p-10 md:p-14 min-h-[360px] flex flex-col justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeCapability.id}
                    initial={reduced ? undefined : { opacity: 0, y: 12 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -10 }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-8"
                  >
                    <div className="flex items-center justify-between border-b border-white/12 pb-5">
                      <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#9A9DA4]">
                        Module {activeCapability.num}
                      </span>
                      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#D4D6DC]">
                        {activeCapability.domain}
                      </span>
                    </div>

                    <div className="space-y-4">
                      <h3 className="font-display text-[32px] md:text-[38px] font-semibold tracking-[-0.03em] leading-[1.06] text-white">
                        {activeCapability.title}
                      </h3>
                      <p className="type-body-l text-[#B8BBC2] max-w-[44ch]">
                        {activeCapability.summary}
                      </p>
                    </div>

                    <ul className="flex flex-wrap gap-x-8 gap-y-2 pt-2 border-t border-white/10">
                      {activeCapability.specs.map((spec) => (
                        <li
                          key={spec}
                          className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#A8ABB2]"
                        >
                          {spec}
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                </AnimatePresence>

                <div className="pt-10">
                  <MagneticButton
                    to={activeCapability.to}
                    variant="solidLight"
                    size="md"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Open {activeCapability.title}
                  </MagneticButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          04. ATLAS & CLOSING — Monochrome Obsidian Split, Single Left Edge
          ===================================================================== */}
      <section
        id="atlas"
        className="surface-dark bg-[#0A0A0B] text-[#F4F4F2] py-32 md:py-44"
      >
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 grid grid-cols-1 lg:grid-cols-12 gap-14 items-end">
          <RevealBlock className="lg:col-span-8 space-y-8">
            <span className="type-eyebrow text-[#9A9DA4]">04 / Open Atlas</span>
            <h2 className="font-display font-bold tracking-[-0.045em] leading-[0.9] text-[clamp(3rem,8vw,7.5rem)] text-white">
              Start observing.
            </h2>
            <p className="type-body-l text-[#B4B6BA] max-w-[46ch]">
              Full workspace access on sign-in. Inspect live spatial layers, verify field
              evidence, and run hydrology scenarios without permission gates.
            </p>
            <div className="flex flex-wrap items-center gap-6 pt-2">
              <MagneticButton
                to={isAuthenticated ? '/app' : '/sign-up'}
                variant="solidLight"
                size="lg"
                trailingIcon={<ArrowRight className="h-4 w-4" />}
              >
                {isAuthenticated ? 'Enter workspace' : 'Create account'}
              </MagneticButton>
              <Link
                to="/explore"
                className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#C8CBD1] hover:text-white underline underline-offset-4 decoration-white/30 hover:decoration-white transition-colors"
              >
                Explore public map
              </Link>
            </div>
          </RevealBlock>

          <RevealBlock delay={0.1} className="lg:col-span-4 space-y-6 border-t border-white/15 pt-8">
            <div className="space-y-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E9197]">
                Provenance Classes
              </span>
              <p className="type-body-s text-[#C8CBD1]">
                Measured · Imported · Reported · Calculated · Inferred · Unavailable
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E9197]">
                Physics Stack
              </span>
              <p className="type-body-s text-[#C8CBD1]">
                EPA SWMM 5.2 · BACI Statistics · PostGIS Spatial Index
              </p>
            </div>
            <Link
              to="/research"
              className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-white/80 hover:text-white transition-colors"
            >
              <span>Read research archive</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </RevealBlock>
        </div>
      </section>
    </PublicShell>
  );
};
