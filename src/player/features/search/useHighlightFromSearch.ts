import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * When a page is opened from a search result, scroll the chosen track or
 * sound into view and briefly outline it.
 */
export function useHighlightFromSearch(
  attribute: "data-track-id" | "data-sound-id",
) {
  const location = useLocation();
  const highlight = (location.state as { highlight?: string } | null)
    ?.highlight;

  useEffect(() => {
    if (!highlight) {
      return;
    }
    // Wait a moment for the list to render
    const timer = setTimeout(() => {
      const element = document.querySelector<HTMLElement>(
        `[${attribute}="${CSS.escape(highlight)}"]`,
      );
      if (!element) {
        return;
      }
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      element.animate(
        [
          {
            outline: "2px solid rgba(196, 167, 255, 1)",
            outlineOffset: "-2px",
          },
          {
            outline: "2px solid rgba(196, 167, 255, 0)",
            outlineOffset: "-2px",
          },
        ],
        { duration: 2500, easing: "ease-in" },
      );
    }, 150);
    return () => clearTimeout(timer);
  }, [highlight, attribute]);
}
