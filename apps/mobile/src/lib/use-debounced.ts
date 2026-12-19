import { useEffect, useState } from "react";

/**
 * The value once it has stopped changing for `ms`. Search fields use it so a
 * query (and a network request) runs per pause in typing, not per keystroke.
 */
export function useDebounced<T>(value: T, ms = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}
