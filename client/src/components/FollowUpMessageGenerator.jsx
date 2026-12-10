import { useState } from "react";
import { apiRequest, getFriendlyError } from "../lib/api.js";

export default function FollowUpMessageGenerator({ token, targetType, targetId, targetName }) {
  const [tone, setTone] = useState("professional");
  const [channel, setChannel] = useState("email");
  const [draft, setDraft] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");

  async function generateMessage() {
    if (!targetId || isGenerating) return;
    setIsGenerating(true);
    setError("");
    setCopyNotice("");
    setDraft(null);
    const endpoint = targetType === "deal"
      ? `/api/deals/${encodeURIComponent(targetId)}/follow-up-message/generate`
      : `/api/clients/${encodeURIComponent(targetId)}/follow-up-message/generate`;

    try {
      const result = await apiRequest(endpoint, {
        method: "POST",
        token,
        body: JSON.stringify({ tone, channel }),
      });
      const generated = result?.followUpMessage;
      if (!generated || typeof generated.subject !== "string" || typeof generated.message !== "string" || !generated.message.trim()) {
        throw new Error("The AI response was incomplete. Please try generating the message again.");
      }
      setDraft({ subject: generated.subject, message: generated.message });
    } catch (requestError) {
      setError(getFriendlyError(requestError));
    } finally {
      setIsGenerating(false);
    }
  }

  async function copyMessage() {
    if (!draft?.message.trim()) return;
    const text = channel === "email" ? `Subject: ${draft.subject}\n\n${draft.message}` : draft.message;
    setError("");
    setCopyNotice("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(text);
      setCopyNotice(channel === "email" ? "Email draft copied." : "Message copied.");
    } catch {
      setError("Could not copy automatically. Select the draft text and copy it manually.");
    }
  }

  return (
    <section className="follow-up-message-panel" aria-labelledby={`follow-up-message-title-${targetType}-${targetId}`}>
      <div className="follow-up-message-heading">
        <div><span className="panel-eyebrow">AI FOLLOW-UP</span><h2 id={`follow-up-message-title-${targetType}-${targetId}`}>Draft a message</h2><p>Review, edit, and copy a follow-up for {targetName || (targetType === "deal" ? "this deal" : "this client")}.</p></div>
        <span className="follow-up-message-mark" aria-hidden="true">AI</span>
      </div>

      <div className="follow-up-message-options">
        <label><span>Format</span><select value={channel} onChange={(event) => { setChannel(event.target.value); setDraft(null); setCopyNotice(""); }} disabled={isGenerating}><option value="email">Email</option><option value="message">Short message</option></select></label>
        <label><span>Tone</span><select value={tone} onChange={(event) => { setTone(event.target.value); setDraft(null); setCopyNotice(""); }} disabled={isGenerating}><option value="professional">Professional</option><option value="friendly">Friendly</option><option value="brief">Brief</option></select></label>
        <button type="button" className="primary-button" onClick={() => void generateMessage()} disabled={isGenerating}>{isGenerating ? <><span className="spinner" /> Drafting…</> : <>Generate draft <span aria-hidden="true">→</span></>}</button>
      </div>

      <p className="follow-up-message-note">Uses workspace client, deal stage, and recent follow-up context when available. Nothing is sent automatically.</p>
      {error && <div className="follow-up-message-alert" role="alert">{error}</div>}
      {copyNotice && <div className="follow-up-message-success" role="status">{copyNotice}</div>}

      {draft && <div className="follow-up-message-editor">
        {channel === "email" && <label className="follow-up-message-field">Subject<input value={draft.subject} onChange={(event) => setDraft((current) => ({ ...current, subject: event.target.value }))} maxLength={180} /></label>}
        <label className="follow-up-message-field">{channel === "email" ? "Email body" : "Message"}<textarea value={draft.message} onChange={(event) => setDraft((current) => ({ ...current, message: event.target.value }))} maxLength={4000} rows={7} /></label>
        <div className="follow-up-message-editor-footer"><span>Editable draft · {draft.message.length.toLocaleString()} / 4,000 characters</span><button className="secondary-button" type="button" onClick={() => void copyMessage()} disabled={!draft.message.trim()}>{channel === "email" ? "Copy email" : "Copy message"}</button></div>
      </div>}
    </section>
  );
}
