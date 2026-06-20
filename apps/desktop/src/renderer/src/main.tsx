import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: any) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          padding: "2rem", fontFamily: "monospace", color: "#f87171",
          background: "#08080f", minHeight: "100vh", whiteSpace: "pre-wrap"
        }}>
          <h2 style={{ color: "#f43f5e", marginBottom: "1rem" }}>⚠️ Renderer Crash</h2>
          <strong>{this.state.error.message}</strong>
          <pre style={{ marginTop: "1rem", fontSize: "0.8rem", color: "#9ca3af" }}>
            {this.state.error.stack}
          </pre>
          <p style={{ marginTop: "1.5rem", color: "#9ca3af" }}>
            Open DevTools (View → Toggle Developer Tools) for full console output.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
