import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("index.html に #root がありません");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
