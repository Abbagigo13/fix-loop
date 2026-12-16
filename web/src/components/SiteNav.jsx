import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, ShieldCheck, X } from "lucide-react";

const SECTION_LINKS = [
  { id: "how-it-works", label: "How it works" },
  { id: "features", label: "Features" },
  { id: "architecture", label: "Architecture" },
  { id: "faq", label: "FAQ" },
];

export default function SiteNav() {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const onLanding = pathname === "/";

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="site-nav">
      <div className="site-nav-inner">
        <Link to="/" className="site-brand" onClick={closeMenu}>
          <span className="site-brand-mark" aria-hidden="true">
            <ShieldCheck size={18} />
          </span>
          <span>FixLoop</span>
        </Link>

        <nav className={`site-nav-links ${menuOpen ? "is-open" : ""}`} aria-label="Site navigation">
          {SECTION_LINKS.map((link) =>
            onLanding ? (
              <a
                key={link.id}
                href={`#${link.id}`}
                className="site-nav-link"
                onClick={closeMenu}
              >
                {link.label}
              </a>
            ) : (
              <Link
                key={link.id}
                to={`/#${link.id}`}
                className="site-nav-link"
                onClick={closeMenu}
              >
                {link.label}
              </Link>
            )
          )}
          <Link to="/docs" className="site-nav-link" onClick={closeMenu}>
            Docs
          </Link>
          <Link to="/app" className="btn btn-primary site-nav-cta" onClick={closeMenu}>
            Launch app
          </Link>
        </nav>

        <button
          type="button"
          className="site-menu-button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
    </header>
  );
}
