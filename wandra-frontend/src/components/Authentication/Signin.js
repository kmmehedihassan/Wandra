import React, { useState } from "react";
import { BsEye, BsEyeSlash } from "react-icons/bs";
import { publicFetch, saveSession } from "../../api";

const Signin = ({ onForgot }) => {
  const [form, setForm] = useState({ username: "", password: "" });
  const [errors, setErrors] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setErrors({ ...errors, [e.target.name]: "", form: "" });
  };

  const validate = () => {
    const next = {};
    if (!form.username.trim()) next.username = "Enter your username or email";
    if (!form.password) next.password = "Password is required";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    try {
      const data = await publicFetch("/auth/login", {
        body: { username: form.username.trim(), password: form.password },
        fallback: "Login unsuccessful. Try again!",
      });
      saveSession(data); // the navbar closes the modal once the session exists
    } catch (err) {
      setErrors({ form: err.status === 0 ? "Could not reach the server. Try again later." : err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="field">
        <label className="field-label" htmlFor="login-user">Username or email</label>
        <input
          id="login-user"
          name="username"
          className={`input${errors.username ? " is-invalid" : ""}`}
          value={form.username}
          onChange={handleChange}
          autoComplete="username"
          autoFocus
        />
        {errors.username && <span className="field-error">{errors.username}</span>}
      </div>
      <div className="field">
        <div className="row-between">
          <label className="field-label" htmlFor="login-pass">Password</label>
          <button type="button" className="link-btn" onClick={onForgot}>
            Forgot password?
          </button>
        </div>
        <div className="password-wrap">
          <input
            id="login-pass"
            name="password"
            type={showPassword ? "text" : "password"}
            className={`input${errors.password ? " is-invalid" : ""}`}
            value={form.password}
            onChange={handleChange}
            autoComplete="current-password"
          />
          <button
            type="button"
            className="password-toggle"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <BsEyeSlash /> : <BsEye />}
          </button>
        </div>
        {errors.password && <span className="field-error">{errors.password}</span>}
      </div>
      {errors.form && <div className="alert alert-error mt-2" role="alert">{errors.form}</div>}
      <button type="submit" className="btn btn-primary btn-block mt-3" disabled={submitting}>
        {submitting ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
};

export default Signin;
