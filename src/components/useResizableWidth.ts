"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

const STORAGE_KEY = "sarmapper.chatWidth";
/** Narrowest the chat column may be dragged. */
export const MIN_CHAT_WIDTH = 300;
/** Widest the chat column grows: its 720px text column plus room for the
 *  scrollbar, so it never widens into empty space beside the text. */
export const MAX_CHAT_WIDTH = 760;
/** Room always left for the map beside the chat. */
export const MIN_MAP_WIDTH = 360;
const KEY_STEP = 24;

function clampWidth(width: number, containerWidth: number) {
  return Math.round(Math.max(MIN_CHAT_WIDTH, Math.min(width, MAX_CHAT_WIDTH, containerWidth - MIN_MAP_WIDTH)));
}

/**
 * A width the person sets by dragging a handle, kept between visits. Until
 * they drag, `width` is null and the column keeps its default sizing.
 */
export function useResizableWidth() {
  const [width, setWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const columnRef = useRef<HTMLDivElement>(null);

  // Read after hydration, since the server can't see localStorage.
  useEffect(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    if (saved > 0) setWidth(saved);
  }, []);

  const commit = useCallback((next: number | null) => {
    setWidth(next);
    if (next === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(next));
  }, []);

  const bounds = () => {
    const column = columnRef.current;
    const container = column?.parentElement;
    if (!column || !container) return null;
    return { column: column.getBoundingClientRect(), container: container.getBoundingClientRect() };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragging) return;
    const b = bounds();
    if (b) commit(clampWidth(e.clientX - b.column.left, b.container.width));
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const step = e.key === "ArrowLeft" ? -KEY_STEP : e.key === "ArrowRight" ? KEY_STEP : 0;
    if (e.key === "Home" || e.key === "End") {
      const b = bounds();
      if (!b) return;
      e.preventDefault();
      commit(clampWidth(e.key === "Home" ? 0 : Infinity, b.container.width));
      return;
    }
    if (!step) return;
    const b = bounds();
    if (!b) return;
    e.preventDefault();
    commit(clampWidth(b.column.width + step, b.container.width));
  };

  // Keep text from being selected while dragging across the page.
  useEffect(() => {
    if (!dragging) return;
    const { userSelect, cursor } = document.body.style;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    return () => {
      document.body.style.userSelect = userSelect;
      document.body.style.cursor = cursor;
    };
  }, [dragging]);

  /** Sets --chat-w, the column's width clamped to the same limits in CSS, so
   *  a smaller window never squeezes the map below its minimum. */
  const style =
    width === null
      ? undefined
      : ({
          "--chat-w": `max(${MIN_CHAT_WIDTH}px, min(${width}px, ${MAX_CHAT_WIDTH}px, calc(100% - ${MIN_MAP_WIDTH}px)))`,
        } as CSSProperties);

  return {
    width,
    dragging,
    columnRef,
    style,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown,
      onDoubleClick: () => commit(null),
    },
  };
}
