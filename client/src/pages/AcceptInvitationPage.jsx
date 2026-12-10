import { useState } from "react";
import AppLink from "../components/AppLink.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import TextField from "../components/TextField.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, useSearch } from "../lib/navigation.js";

function passwordByteLength(value) {
  return new TextEncoder().encode(value).length;
}

function invitationError(error) {
  const message = getFriendlyError(error);
  if (/invalid|expired|already used/i.test(message)) {
    return "This invitation link is invalid, expired, or has already been used. Ask your workspace admin for a new invitation.";
  }
  if (/account with this email already exists/i.test(message)) {
    return "An account with this email already exists. Sign in with that account instead.";
  }
  return message;
}

function validate(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = "Enter your name.";
  else if (values.name.trim().length > 120) errors.name = "Name must be 120 characters or fewer.";
  if (!values.password) errors.password = "Create a password.";
  else if (values.password.length < 8) errors.password = "Use at least 8 characters.";
  else if (passwordByteLength(values.password) > 72) errors.password = "Password must be no more than 72 bytes.";
  return errors;
}

export default function AcceptInvitationPage() {
  const search = useSearch();
  const invitationToken = new URLSearchParams(search).get("token") || "";
  const { establishSession } = useAuth();
  const [values, setValues] = useState({ name: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [acceptedSession, setAcceptedSession] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
    setFormError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (!invitationToken) {
      setFormError("This invitation link is invalid. Ask your workspace admin to send you a new link.");
      return;
    }
    const nextErrors = validate(values);
    setErrors(nextErrors);
    setFormError("");
    if (Object.keys(nextErrors).length > 0) return;
    setIsSubmitting(true);
    try {
      const result = await apiRequest("/api/invitations/accept", {
        method: "POST",
        body: JSON.stringify({ token: invitationToken, name: values.name.trim(), password: values.password }),
      });
      if (!result?.token || !result?.user) throw new Error("The server did not return the accepted invitation session. Please contact your workspace admin.");
      setAcceptedSession(result);
      setFormError("");
      navigate("/accept-invitation", { replace: true });
    } catch (error) {
      setFormError(invitationError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  function continueToWorkspace() {
    try {
      establishSession(acceptedSession.token, acceptedSession.user);
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setFormError(getFriendlyError(error));
    }
  }

  return (
    <AuthLayout mode="invitation">
      {acceptedSession ? (
        <div className="invitation-accepted-state">
          <span className="invitation-accepted-mark" aria-hidden="true">✓</span>
          <span className="form-eyebrow">INVITATION ACCEPTED</span>
          <h2>Welcome to ClientPulse, {acceptedSession.user.name}.</h2>
          <p>You joined the workspace as a <strong>{acceptedSession.user.role}</strong>. Your invitation has been accepted and can’t be used again.</p>
          {formError && <div className="form-alert" role="alert">{formError}</div>}
          <button className="primary-button" type="button" onClick={continueToWorkspace}>Continue to your workspace <span aria-hidden="true">→</span></button>
        </div>
      ) : (
        <>
          <div className="form-heading">
            <span className="form-eyebrow">JOIN YOUR TEAM</span>
            <h2>Accept your invitation</h2>
            <p>Create your account details to join the ClientPulse workspace.</p>
          </div>
          {!invitationToken && <div className="invitation-link-error" role="alert"><strong>Invitation link missing</strong><p>Open the complete link shared by your workspace admin, or ask them to send a new invitation.</p></div>}
          <form className="auth-form invitation-accept-form" onSubmit={submit} noValidate>
            {formError && <div className="form-alert" role="alert">{formError}</div>}
            <TextField id="invitee-name" name="name" label="Your name" placeholder="Alex Morgan" value={values.name} onChange={update} error={errors.name} autoComplete="name" maxLength={120} required />
            <div className="password-field">
              <TextField id="invitee-password" name="password" type={showPassword ? "text" : "password"} label="Create password" placeholder="At least 8 characters" value={values.password} onChange={update} error={errors.password} autoComplete="new-password" minLength={8} required />
              <button className="password-toggle" type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button>
            </div>
            <button className="primary-button" type="submit" disabled={!invitationToken || isSubmitting}>{isSubmitting ? <><span className="spinner" /> Accepting invitation…</> : <>Accept invitation <span aria-hidden="true">→</span></>}</button>
          </form>
          <p className="form-switch invitation-login-link">Already have a ClientPulse account? <AppLink href="/login">Sign in</AppLink></p>
        </>
      )}
    </AuthLayout>
  );
}
