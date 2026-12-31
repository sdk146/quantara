import React, { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CodeSample({ children, language = "Shell" }) {
  const [status, setStatus] = useState("");
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(children);
      setStatus("Copied");
    } catch {
      setStatus("Select the code to copy it manually.");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(""), 3500);
  }
  return (
    <div className="docSample">
      <div>
        <span>{language}</span>
        <span role="status">{status}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={"Copy " + language + " example"}
          title="Copy code"
        >
          {status === "Copied" ? <Check /> : <Copy />}
        </button>
      </div>
      <pre>
        <code>{children}</code>
      </pre>
    </div>
  );
}
