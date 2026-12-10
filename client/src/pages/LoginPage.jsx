import { useState } from "react";
import AppLink from "../components/AppLink.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import TextField from "../components/TextField.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { getFriendlyError } from "../lib/api.js";
import { navigate } from "../lib/navigation.js";

function validate(values) {
  const errors = {};
  if (!values.email.trim()) errors.email = "Enter your email address.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = "Enter a valid email address.";
  if (!values.password) errors.password = "Enter your password.";
  return errors;
}

export default function LoginPage() {
  const { signIn } = useAuth();
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
    setFormError("");
  }

  async function submit(event) {
    event.preventDefault();
    const nextErrors = validate(values);
    setErrors(nextErrors);
    setFormError("");
    if (Object.keys(nextErrors).length) return;

    setIsSubmitting(true);
    try {
      await signIn(values.email.trim(), values.password);
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout mode="login">
      <div className="form-heading">
        <span className="form-eyebrow">WELCOME BACK</span>
        <h2>Sign in to your workspace</h2>
        <p>Pick up right where your client relationships are.</p>
      </div>

      <form className="auth-form" onSubmit={submit} noValidate>
        {formError && <div className="form-alert" role="alert">{formError}</div>}
        <TextField
          id="login-email"
          name="email"
          type="email"
          label="Work email"
          placeholder="you@company.com"
          value={values.email}
          onChange={update}
          error={errors.email}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck="false"
          required
        />
        <div className="password-field">
          <TextField
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            label="Password"
            placeholder="Enter your password"
            value={values.password}
            onChange={update}
            error={errors.password}
            autoComplete="current-password"
            required
          />
          <button className="password-toggle" type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"}>
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? <><span className="spinner" /> Signing in…</> : <>Sign in <span aria-hidden="true">→</span></>}
        </button>
        <p className="form-switch">New to ClientPulse? <AppLink href="/signup">Create your workspace</AppLink></p>
      </form>
      <p className="secure-note"><span aria-hidden="true">✦</span> Your workspace is private and protected.</p>
    </AuthLayout>
  );
}
