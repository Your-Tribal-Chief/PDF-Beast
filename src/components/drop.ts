import { useEffect } from "react";

/**
 * One app-wide drop handler. Whichever view registered last receives dropped
 * paths (a tool page takes them as inputs); otherwise they open in the reader.
 */
type Handler = (paths: string[]) => void;
const stack: Handler[] = [];
let fallback: Handler = () => {};

export const setDropFallback = (h: Handler) => (fallback = h);
export const dispatchDrop = (paths: string[]) => (stack[stack.length - 1] ?? fallback)(paths);

export function useDropTarget(handler: Handler) {
  useEffect(() => {
    stack.push(handler);
    return () => {
      const i = stack.lastIndexOf(handler);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [handler]);
}
