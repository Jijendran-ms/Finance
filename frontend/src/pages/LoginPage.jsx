import { useState } from "react";
import {
  Landmark,
  UserRound,
  LockKeyhole,
  Eye,
  EyeOff,
} from "lucide-react";

import { signIn } from "../services/api";
import "../styles/login.css";

export default function LoginPage({ onSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();

    if (pending) return;

    setError("");
    setPending(true);

    try {
      const user = await signIn(username.trim(), password);

      setPassword("");
      onSuccess(user);
    } catch (e) {
      setError(
        e.response?.data?.message ||
        "Unable to connect. Check that the backend is running."
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">

        <div className="login-heading">
          <div className="login-logo">
            <Landmark size={30} />
          </div>

          <h1>Welcome back</h1>

          <h2>SM FINANCE</h2>

          <p>Login to your account</p>
        </div>

        <form onSubmit={submit}>

          <label htmlFor="login-username">
            Username
          </label>

          <div className="login-input">
            <UserRound size={19} />

            <input
              id="login-username"
              type="text"
              placeholder="Enter username"
              autoComplete="username"
              value={username}
              onChange={(e) =>
                setUsername(e.target.value)
              }
              maxLength={128}
              required
            />
          </div>

          <label htmlFor="login-password">
            Password
          </label>

          <div className="login-input">
            <LockKeyhole size={19} />

            <input
              id="login-password"
              type={visible ? "text" : "password"}
              placeholder="Enter password"
              autoComplete="current-password"
              value={password}
              onChange={(e) =>
                setPassword(e.target.value)
              }
              maxLength={256}
              required
            />

            <button
              type="button"
              className="password-toggle"
              aria-label={
                visible ? "Hide password" : "Show password"
              }
              onClick={() => setVisible(!visible)}
            >
              {visible ? (
                <EyeOff size={19} />
              ) : (
                <Eye size={19} />
              )}
            </button>
          </div>

          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="login-submit"
            disabled={pending}
          >
            {pending ? "Logging in..." : "Login"}
          </button>

        </form>
      </section>

      <div className="login-footer">
        © {new Date().getFullYear()} Senthur Murugan Finance
      </div>
    </main>
  );
}