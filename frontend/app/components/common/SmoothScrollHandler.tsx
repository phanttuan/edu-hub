"use client";

import { useEffect } from "react";
import { smoothScrollTo } from "@/lib/smooth-scroll";

export default function SmoothScrollHandler() {
  useEffect(() => {
    function handleAnchorClick(e: MouseEvent) {
      const anchor = (e.target as HTMLElement).closest('a[href*="#"]');
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref) return;

      // Extract the hash part (supports both "#section" and "/#section")
      const hashIndex = rawHref.indexOf("#");
      if (hashIndex === -1) return;

      const hash = rawHref.slice(hashIndex);
      if (hash === "#" || hash.length <= 1) return;

      let targetId = hash.slice(1);
      // Fallback alias: #about points to #problem if #about doesn't exist
      if (targetId === "about" && !document.getElementById("about")) {
        targetId = "problem";
      }

      const targetElement = document.getElementById(targetId);
      if (!targetElement) return;

      // Prevent immediate abrupt jump
      e.preventDefault();
      e.stopPropagation();

      // Fixed navbar offset
      const navbarOffset = 76;
      const targetY =
        targetElement.getBoundingClientRect().top + window.pageYOffset - navbarOffset;
      if (Math.abs(targetY - window.pageYOffset) < 4) return;

      // Cuộn mượt (dùng chung với logo footer), xong thì cập nhật #hash trên URL mà không nhảy trang
      smoothScrollTo(targetY, () => window.history.pushState(null, "", hash));
    }

    // Capture click in capture phase to override default link behaviors
    document.addEventListener("click", handleAnchorClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleAnchorClick, { capture: true });
    };
  }, []);

  return null;
}
