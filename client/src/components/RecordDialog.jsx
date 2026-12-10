import { useEffect } from "react";

export default function RecordDialog({ title, description, onClose, children }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  return (
    <div
      className="record-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="record-dialog" role="dialog" aria-modal="true" aria-labelledby="record-dialog-title" aria-describedby="record-dialog-description">
        <header className="record-dialog-header">
          <div><span className="page-overline">CLIENTPULSE WORKSPACE</span><h2 id="record-dialog-title">{title}</h2><p id="record-dialog-description">{description}</p></div>
          <button className="dialog-close" type="button" onClick={onClose} aria-label="Close dialog">×</button>
        </header>
        {children}
      </section>
    </div>
  );
}
