import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bug,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  FileCheck2,
  FileText,
  History,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import SiteNav from "../components/SiteNav.jsx";
import SiteFooter from "../components/SiteFooter.jsx";
import Reveal from "../components/Reveal.jsx";
import ArchitectureDiagram from "../components/ArchitectureDiagram.jsx";
import { FAQ_ITEMS } from "../content/faq.js";
import { usePageMeta } from "../utils/usePageMeta.js";

const HERO_BARS = Array.from({ length: 58 }, (_, index) => {
  const wave = Math.sin(index * 0.52) * 22 + Math.sin(index * 0.17) * 14;
  const height = Math.max(16, Math.min(96, 48 + wave + (index % 5) * 4));
  return { height, delay: (index % 8) * 120 };
});

const OVERVIEW_CARDS = [
  {
    icon: Lock,
    title: "Locked tests",
    text: "A model turns your spec into tests once. The file is hashed and checked before every attempt.",
  },
  {
    icon: RefreshCw,
    title: "Auto-fix loop",
    text: "Compile and test failures go back to the model with the contract. The locked tests stay untouched.",
  },
  {
    icon: ShieldAlert,
    title: "Attacker pass",
    text: "A breaker pass writes attack tests for access control, ordering, boundaries, reentrancy, and drained funds.",
  },
  {
    icon: FileCheck2,
    title: "Proof report",
    text: "The run keeps hashes, attempts, breaker findings, and the final contract source.",
  },
];

const STEPS = [
  {
    icon: FileText,
    title: "Describe the contract in plain English.",
    text: "Write the behaviour you want, up to 1,500 characters. Pick an example or use the vulnerable-vault demo.",
  },
  {
    icon: Lock,
    title: "Tests are generated once, hashed and locked.",
    text: "The engine writes test/Generated.test.js, hashes it, and verifies the hash before every attempt.",
  },
  {
    icon: RefreshCw,
    title: "The model writes the contract and the loop fixes failures.",
    text: "Each failure returns the contract and exact error output to the model. The tests are never in the repair prompt as an editable target.",
  },
  {
    icon: ShieldAlert,
    title: "The breaker pass attacks the contract.",
    text: "A second test file tries to break it. Real findings go back to the model until both test files pass, up to three breaker rounds.",
  },
  {
    icon: CheckCircle2,
    title: "You get a result with hashes, attempts and the contract.",
    text: "The result card shows status, hardening, attempts used, total time, the test hash, and the generated Solidity.",
  },
];

const FEATURES = [
  {
    icon: Lock,
    title: "Locked tests",
    text: "The original test file is generated once, hashed with SHA-256, and verified before every compile and test run.",
  },
  {
    icon: RefreshCw,
    title: "Broken-test detection and re-locking",
    text: "TypeError, ReferenceError, and SyntaxError in test code are treated as broken tests, regenerated up to two times, and re-locked with old and new hashes.",
  },
  {
    icon: ShieldAlert,
    title: "Breaker pass",
    text: "Attack tests cover access control, wrong-order and duplicate calls, zero and extreme values, timing edges, reentrancy via a malicious receiver, and funds stuck or drained.",
  },
  {
    icon: Activity,
    title: "Live run timeline",
    text: "Server-Sent Events stream every phase, attempt, re-lock, breaker round, and finding to the dashboard.",
  },
  {
    icon: History,
    title: "Run history",
    text: "Every run is saved under runs/ as JSON and can be reopened from the dashboard.",
  },
  {
    icon: FileCheck2,
    title: "Proof report with hashes",
    text: "The final card keeps the test hash, attempts used, total time, hardening status, and contract source with a copy button.",
  },
  {
    icon: Cpu,
    title: "Open-weight models through Nexus",
    text: "The engine uses FIXLOOP_MODEL when set, or falls back to the nexus router for open-weight Fireworks models.",
  },
];

export default function LandingPage() {
  usePageMeta(
    "FixLoop — Ship contracts, stress-tested.",
    "FixLoop turns plain-English specs into locked tests, Solidity contracts, and an attacker hardening pass."
  );

  const [openFaq, setOpenFaq] = useState(0);

  return (
    <div className="landing-page">
      <SiteNav />

      <main>
        <section className="hero-section">
          <div className="hero-glow" aria-hidden="true" />
          <div className="hero-content">
            <Reveal className="hero-badge" delay={0}>
              <Sparkles size={14} />
              AI-assisted contract hardening
            </Reveal>
            <Reveal as="h1" className="hero-title" delay={80}>
              Ship contracts,
              <br />
              stress-tested.
            </Reveal>
            <Reveal as="p" className="hero-subtitle" delay={160}>
              Turn a plain-English spec into locked tests, a Solidity contract, and an attacker pass
              that tries to break it before you ship.
            </Reveal>
            <Reveal className="hero-actions" delay={240}>
              <Link to="/app" className="btn btn-primary btn-lg">
                Launch app
                <ArrowRight size={17} />
              </Link>
              <Link to="/docs" className="btn btn-secondary btn-lg">
                Read the docs
              </Link>
            </Reveal>
            <Reveal as="p" className="hero-note" delay={320}>
              Built with Fireworks Nexus.
            </Reveal>
          </div>

          <div className="hero-bars" aria-hidden="true">
            {HERO_BARS.map((bar, index) => (
              <span
                key={index}
                className="hero-bar"
                style={{
                  "--bar-height": `${bar.height}%`,
                  "--bar-delay": `${bar.delay}ms`,
                }}
              />
            ))}
          </div>
        </section>

        <section id="problem" className="section section-light">
          <div className="section-inner">
            <div className="split-heading">
              <Reveal>
                <div className="section-eyebrow">The problem</div>
                <h2 className="section-title">
                  AI can write a contract in seconds. Trusting it is the hard part.
                </h2>
              </Reveal>
              <Reveal delay={100}>
                <p className="section-lead">
                  Small teams are shipping AI-written contracts with tests nobody trusts, while
                  audits are slow and expensive. FixLoop adds a locked test baseline and an
                  adversarial pass before anyone calls it done.
                </p>
              </Reveal>
            </div>

            <div className="problem-grid">
              {[
                {
                  icon: AlertTriangle,
                  title: "Tests nobody trusts",
                  text: "If the same model writes the contract and the tests, a passing suite proves less than it looks.",
                },
                {
                  icon: Clock,
                  title: "Audits are slow",
                  text: "A full audit is still necessary, but waiting for one to find basic bugs is expensive.",
                },
                {
                  icon: FileText,
                  title: "Proof gets lost",
                  text: "Hashes, attempts, and failures disappear into chat logs instead of a saved run record.",
                },
              ].map((item, index) => {
                const Icon = item.icon;
                return (
                  <Reveal key={item.title} className="problem-card" delay={index * 80}>
                    <div className="problem-icon" aria-hidden="true">
                      <Icon size={18} />
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.text}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="overview" className="section section-dark">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">Overview</div>
              <h2 className="section-title">What FixLoop is</h2>
              <p className="section-lead">
                A local pipeline that writes tests once, locks them, loops on the contract until they
                pass, then runs an attacker pass and fixes real findings.
              </p>
            </Reveal>

            <div className="overview-grid">
              {OVERVIEW_CARDS.map((card, index) => {
                const Icon = card.icon;
                return (
                  <Reveal key={card.title} className="landing-card" delay={index * 80}>
                    <div className="landing-card-icon" aria-hidden="true">
                      <Icon size={19} />
                    </div>
                    <h3>{card.title}</h3>
                    <p>{card.text}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="section section-light">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">How it works</div>
              <h2 className="section-title">Five steps from spec to proof</h2>
            </Reveal>

            <div className="how-grid">
              <div className="how-steps">
                {STEPS.map((step, index) => {
                  const Icon = step.icon;
                  return (
                    <Reveal key={step.title} className="how-step" delay={index * 70}>
                      <div className="how-step-number mono">0{index + 1}</div>
                      <div className="how-step-icon" aria-hidden="true">
                        <Icon size={18} />
                      </div>
                      <div>
                        <h3>{step.title}</h3>
                        <p>{step.text}</p>
                      </div>
                    </Reveal>
                  );
                })}
              </div>

              <Reveal className="how-timeline-card" delay={160}>
                <div className="how-timeline-header">
                  <span className="mono">run timeline</span>
                  <span className="badge badge-accent">live</span>
                </div>
                <div className="how-timeline">
                  {[
                    { label: "Tests generated", meta: "locked · sha256", state: "done" },
                    { label: "Attempt 1", meta: "compile + locked tests", state: "done" },
                    { label: "Breaker round", meta: "attack tests + findings", state: "active" },
                    { label: "Hardened", meta: "hashes + contract source", state: "pending" },
                  ].map((node, index) => (
                    <div key={node.label} className={`how-node is-${node.state}`}>
                      <span className="how-node-dot" aria-hidden="true" />
                      <div>
                        <div className="how-node-title">{node.label}</div>
                        <div className="how-node-meta mono">{node.meta}</div>
                      </div>
                      <span className="how-node-index mono">{index + 1}</span>
                    </div>
                  ))}
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        <section id="features" className="section section-dark">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">Features</div>
              <h2 className="section-title">Built for honest iteration</h2>
              <p className="section-lead">
                Everything in the dashboard maps to a real step in the engine. No invented scores or
                security guarantees.
              </p>
            </Reveal>

            <div className="features-grid">
              {FEATURES.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <Reveal key={feature.title} className="landing-card feature-card" delay={index * 60}>
                    <div className="landing-card-icon" aria-hidden="true">
                      <Icon size={19} />
                    </div>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="architecture" className="section section-light">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">Architecture</div>
              <h2 className="section-title">Small, local, and inspectable</h2>
              <p className="section-lead">
                The dashboard talks to one Express API. The API streams events and runs the engine,
                which shells out to Hardhat and calls Fireworks models through Nexus.
              </p>
            </Reveal>

            <Reveal className="arch-wrap" delay={80}>
              <ArchitectureDiagram />
            </Reveal>

            <div className="arch-notes">
              {[
                {
                  icon: Lock,
                  title: "The API key never leaves the server",
                  text: "FIREWORKS_API_KEY is read from .env on the server only. It is never sent to the browser, logged, or included in events.",
                },
                {
                  icon: Clock,
                  title: "One run at a time",
                  text: "A second POST /api/runs returns 409 while a run is active, so two runs never fight over contracts/ and test/.",
                },
                {
                  icon: FileText,
                  title: "Every run is saved as JSON",
                  text: "Runs are written under runs/<timestamp>.json with attempts, findings, hashes, events, and the final contract source.",
                },
              ].map((note, index) => {
                const Icon = note.icon;
                return (
                  <Reveal key={note.title} className="arch-note" delay={index * 80}>
                    <div className="problem-icon" aria-hidden="true">
                      <Icon size={18} />
                    </div>
                    <h3>{note.title}</h3>
                    <p>{note.text}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="proof" className="section section-dark">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">Proof</div>
              <h2 className="section-title">A real demo run, not a slogan</h2>
              <p className="section-lead">
                Demo run on <span className="mono">examples/VulnerableVault.sol</span> — an
                intentionally vulnerable contract with a classic reentrancy bug.
              </p>
            </Reveal>

            <div className="proof-grid">
              {[
                { value: "2", label: "reentrancy findings found", icon: Bug },
                { value: "2", label: "findings fixed", icon: CheckCircle2 },
                { value: "13 → 15", label: "tests passing across breaker rounds", icon: Activity },
                { value: "hardened", label: "final hardening status", icon: ShieldCheck },
              ].map((stat, index) => {
                const Icon = stat.icon;
                return (
                  <Reveal key={stat.label} className="proof-card" delay={index * 80}>
                    <Icon size={19} className="proof-icon" aria-hidden="true" />
                    <div className="proof-value">{stat.value}</div>
                    <div className="proof-label">{stat.label}</div>
                  </Reveal>
                );
              })}
            </div>
            <Reveal as="p" className="proof-note" delay={320}>
              Numbers come from the seeded vulnerable-vault demo run. No customer logos, testimonials,
              or invented metrics.
            </Reveal>
          </div>
        </section>

        <section id="faq" className="section section-light">
          <div className="section-inner">
            <Reveal className="section-heading-center">
              <div className="section-eyebrow">FAQ</div>
              <h2 className="section-title">Straight answers</h2>
            </Reveal>

            <div className="faq-list">
              {FAQ_ITEMS.map((item, index) => {
                const open = openFaq === index;
                return (
                  <Reveal key={item.question} className={`faq-item ${open ? "is-open" : ""}`} delay={index * 50}>
                    <button
                      type="button"
                      className="faq-question"
                      aria-expanded={open}
                      aria-controls={`faq-answer-${index}`}
                      onClick={() => setOpenFaq(open ? -1 : index)}
                    >
                      <span>{item.question}</span>
                      <ChevronDown size={18} className="faq-chevron" aria-hidden="true" />
                    </button>
                    <div id={`faq-answer-${index}`} className="faq-answer" hidden={!open}>
                      {item.answer}
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section className="landing-cta">
          <div className="section-inner landing-cta-inner">
            <Reveal>
              <div className="section-eyebrow">Try it locally</div>
              <h2 className="section-title">Run a contract through the loop.</h2>
              <p className="section-lead">
                Start the backend and dashboard, then try your own spec or the vulnerable-vault demo.
              </p>
            </Reveal>
            <Reveal className="hero-actions" delay={120}>
              <Link to="/app" className="btn btn-primary btn-lg">
                Launch app
                <ArrowRight size={17} />
              </Link>
              <Link to="/docs" className="btn btn-secondary btn-lg">
                Read the docs
              </Link>
            </Reveal>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
