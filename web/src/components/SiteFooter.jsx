import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-brand">
            <span className="site-brand-mark" aria-hidden="true">
              <ShieldCheck size={18} />
            </span>
            <span>FixLoop</span>
          </Link>
          <p>Locked tests, an auto-fix loop, and an attacker pass for AI-written contracts.</p>
        </div>

        <div className="site-footer-links">
          <div>
            <div className="site-footer-heading">Product</div>
            <Link to="/app">Dashboard</Link>
            <Link to="/docs">Docs</Link>
            <Link to="/#how-it-works">How it works</Link>
            <Link to="/#features">Features</Link>
          </div>
          <div>
            <div className="site-footer-heading">More</div>
            <Link to="/#architecture">Architecture</Link>
            <Link to="/#faq">FAQ</Link>
            <a href="#github-placeholder" onClick={(event) => event.preventDefault()}>
              GitHub
            </a>
          </div>
        </div>
      </div>

      <div className="site-footer-bottom">
        <span>AI-assisted first draft. Not a security audit.</span>
        <span className="mono">Built with Fireworks Nexus.</span>
      </div>
    </footer>
  );
}
