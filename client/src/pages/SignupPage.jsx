import { useState } from "react";
import AppLink from "../components/AppLink.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import TextField from "../components/TextField.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate } from "../lib/navigation.js";

function passwordByteLength(value) {
  return new TextEncoder().encode(value).length;
}

function validate(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = "Enter your name.";
  else if (values.name.trim().length > 120) errors.name = "Name must be 120 characters or fewer.";
  if (!values.email.trim()) errors.email = "Enter your work email.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = "Enter a valid email address.";
  if (!values.companyName.trim()) errors.companyName = "Enter your company name.";
  else if (values.companyName.trim().length > 160) errors.companyName = "Company name must be 160 characters or fewer.";
  if (!values.workspaceName.trim()) errors.workspaceName = "Enter a workspace name.";
  else if (values.workspaceName.trim().length > 120) errors.workspaceName = "Workspace name must be 120 characters or fewer.";
  if (!values.password) errors.password = "Create a password.";
  else if (values.password.length < 8) errors.password = "Use at least 8 characters.";
  else if (passwordByteLength(values.password) > 72) errors.password = "Password must be no more than 72 bytes.";
  if (!values.confirmPassword) errors.confirmPassword = "Confirm your password.";
  else if (values.password !== values.confirmPassword) errors.confirmPassword = "Passwords do not match.";
  return errors;
}

export default function SignupPage() {
  const { signIn } = useAuth();
  const [values, setValues] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
    companyName: "",
    workspaceName: "",
  });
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
      await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
          companyName: values.companyName.trim(),
          workspaceName: values.workspaceName.trim(),
        }),
      });

      try {
        await signIn(values.email.trim(), values.password);
        navigate("/dashboard", { replace: true });
      } catch {
        setFormError("Your workspace was created, but automatic sign-in failed. Please sign in with your new account.");
      }
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout mode="signup">
      <div className="form-heading signup-heading">
        <span className="form-eyebrow">A BETTER WAY TO KEEP IN TOUCH</span>
        <h2>Start with a little clarity.</h2>
        <p>Create your workspace and bring your client relationships together.</p>
      </div>

      <form className="auth-form signup-form" onSubmit={submit} noValidate>
        {formError && <div className="form-alert" role="alert">{formError}</div>}
        <TextField id="signup-name" name="name" label="Your name" placeholder="Alex Morgan" value={values.name} onChange={update} error={errors.name} autoComplete="name" maxLength={120} required />
        <TextField id="signup-email" name="email" type="email" label="Work email" placeholder="you@company.com" value={values.email} onChange={update} error={errors.email} autoComplete="email" autoCapitalize="none" spellCheck="false" required />
        <div className="field-grid">
          <TextField id="signup-company" name="companyName" label="Company name" placeholder="Northstar Studio" value={values.companyName} onChange={update} error={errors.companyName} autoComplete="organization" maxLength={160} required />
          <TextField id="signup-workspace" name="workspaceName" label="Workspace name" placeholder="Northstar" value={values.workspaceName} onChange={update} error={errors.workspaceName} maxLength={120} required />
        </div>
        <div className="field-grid password-grid">
          <div className="password-field">
            <TextField id="signup-password" name="password" type={showPassword ? "text" : "password"} label="Password" placeholder="At least 8 characters" value={values.password} onChange={update} error={errors.password} autoComplete="new-password" minLength={8} required />
            <button className="password-toggle" type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button>
          </div>
          <TextField id="signup-confirm-password" name="confirmPassword" type={showPassword ? "text" : "password"} label="Confirm password" placeholder="Enter it again" value={values.confirmPassword} onChange={update} error={errors.confirmPassword} autoComplete="new-password" required />
        </div>
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? <><span className="spinner" /> Creating workspace…</> : <>Create workspace <span aria-hidden="true">→</span></>}
        </button>
        <p className="form-switch">Already have an account? <AppLink href="/login">Sign in</AppLink></p>
      </form>
    </AuthLayout>
  );
}
