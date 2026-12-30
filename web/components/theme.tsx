"use client";
import { Moon, Sun } from "lucide-react";
import { Tip } from "./ui";

/** Runs before the first paint, so a remembered theme does not flash. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="light"}`;

export function ThemeSwitch() {
  const flip = () => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Without storage the choice lasts until the page is closed.
    }
  };
  return (
    <Tip text="Light or dark" side="bottom">
      <button type="button" className="icon-button" onClick={flip} aria-label="Switch between light and dark">
        <Moon className="when-light" size={18} strokeWidth={1.75} />
        <Sun className="when-dark" size={18} strokeWidth={1.75} />
      </button>
    </Tip>
  );
}
