import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Experience from "./Experience";
import type { Version } from "./model";
import "./experience.css";

const version = Number(document.documentElement.dataset.version);
if (![1, 2, 3, 4, 5].includes(version)) throw new Error("Unknown experience");
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Experience version={version as Version} />
  </StrictMode>,
);
