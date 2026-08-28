import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { load } from "./data.js";
import "./index.css";

/** imperative boot, used by the jsdom harness and by anyone embedding the app in another page */
export function mount(el = document.getElementById("root")) {
  return load().then(() => createRoot(el).render(<React.StrictMode><App /></React.StrictMode>));
}
if (typeof window !== "undefined") window.ExcelAcademyApp = { mount, load };

load()
  .then(() => createRoot(document.getElementById("root")).render(<React.StrictMode><App /></React.StrictMode>))
  .catch((e) => {
    document.getElementById("root").innerHTML =
      `<div style="padding:24px;font:14px system-ui"><b>boot failed</b><pre style="white-space:pre-wrap">${e.message}</pre>
       <p>start the API (npm run api) or build the Pages bundle (npm run build) so /seed is reachable.</p></div>`;
    throw e;
  });
