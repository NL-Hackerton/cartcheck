import { useState } from 'react';

/** useState that persists a string in localStorage (auditor's city and route survive reloads). */
export function useLocalState(key: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? initial);
  return [
    value,
    (v: string) => {
      localStorage.setItem(key, v);
      setValue(v);
    },
  ];
}
