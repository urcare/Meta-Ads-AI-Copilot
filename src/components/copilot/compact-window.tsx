"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface DocumentPictureInPicture {
  requestWindow(opts: { width: number; height: number }): Promise<Window>;
  window: Window | null;
}

function getPip(): DocumentPictureInPicture | null {
  return typeof window !== "undefined" && "documentPictureInPicture" in window
    ? (window as unknown as { documentPictureInPicture: DocumentPictureInPicture }).documentPictureInPicture
    : null;
}

/** Copy the app's styles and font variables into another window's document. */
function mirrorStyles(target: Window) {
  const doc = target.document;
  const base = doc.createElement("base");
  base.href = window.location.origin + "/";
  doc.head.appendChild(base);
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const style = doc.createElement("style");
      style.textContent = css;
      doc.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        doc.head.appendChild(link);
      }
    }
  }
  doc.documentElement.className = document.documentElement.className;
  doc.body.className = document.body.className + " overflow-hidden";
}

/**
 * A small window that stays visible while the employee works in another tab or
 * application. Document Picture-in-Picture (Chrome / Edge 116+) keeps it on top
 * of other windows; other browsers get a regular popup window instead.
 */
export function useCompactWindow(title: string) {
  const [win, setWin] = useState<Window | null>(null);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);

  useEffect(() => setAlwaysOnTop(Boolean(getPip())), []);

  const open = useCallback(async () => {
    if (win && !win.closed) {
      win.focus();
      return;
    }
    let w: Window | null = null;
    const pip = getPip();
    try {
      w = pip ? await pip.requestWindow({ width: 380, height: 620 }) : window.open("", "copilot-compact", "popup,width=380,height=620");
    } catch {
      w = window.open("", "copilot-compact", "popup,width=380,height=620");
    }
    if (!w) return;
    w.document.title = title;
    mirrorStyles(w);
    w.addEventListener("pagehide", () => setWin(null));
    setWin(w);
  }, [win, title]);

  const close = useCallback(() => {
    win?.close();
    setWin(null);
  }, [win]);

  // Close the compact window if the workspace unmounts.
  useEffect(() => () => win?.close(), [win]);

  return { win, open, close, alwaysOnTop };
}

export function CompactPortal({ win, children }: { win: Window | null; children: React.ReactNode }) {
  if (!win || win.closed) return null;
  return createPortal(children, win.document.body);
}
