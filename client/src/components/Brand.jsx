export default function Brand({ light = false, href = "/login" }) {
  return (
    <a className={`brand${light ? " brand-light" : ""}`} href={href} aria-label="ClientPulse home">
      <span className="brand-symbol" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>client<span className="brand-accent">pulse</span></span>
    </a>
  );
}
