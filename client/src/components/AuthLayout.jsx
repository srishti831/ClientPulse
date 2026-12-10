import Brand from "./Brand.jsx";

export default function AuthLayout({ children, mode }) {
  return (
    <main className="auth-page">
      <section className="auth-frame" aria-label="ClientPulse account access">
        <aside className="auth-showcase">
          <Brand light />
          <div className="showcase-copy">
            <span className="showcase-kicker"><span className="kicker-dot" /> RELATIONSHIPS, IN GOOD SHAPE</span>
            <h1>Make every client relationship count.</h1>
            <p>One calm, clear place to keep work moving and clients feeling looked after.</p>
          </div>
          <div className="showcase-card" aria-hidden="true">
            <div className="showcase-card-top">
              <span className="showcase-card-label">RELATIONSHIP PULSE</span>
              <span className="live-indicator"><i /> ON TRACK</span>
            </div>
            <div className="pulse-line">
              <span className="pulse-number">84</span>
              <span className="pulse-unit">/ 100</span>
              <span className="pulse-trend">↗ 12%</span>
            </div>
            <div className="pulse-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            <div className="showcase-card-footer"><span>CLIENT HEALTH</span><span>STEADY MOMENTUM</span></div>
          </div>
          <div className="showcase-footer"><span>Built for the people behind great work.</span><span>01 / 02</span></div>
        </aside>

        <section className="auth-content">
          <div className="mobile-brand"><Brand /></div>
          <div className="auth-form-wrap">{children}</div>
          <footer className="auth-footer">
            <span>Thoughtful client work starts here.</span>
            <span className="footer-mark">A LITTLE MORE CLARITY, EVERY DAY</span>
          </footer>
        </section>
      </section>
      <p className="page-legal">© 2026 ClientPulse <span>·</span> Client relationships, thoughtfully managed</p>
    </main>
  );
}
