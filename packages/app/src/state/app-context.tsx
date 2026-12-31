import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from "react";
import { appReducer, initialState, type AppState, type AppAction } from "./app-reducer";
import type { FileSystemProvider } from "@karasu-tools/core";
import { closeDocument, closeDocumentFor } from "./open-document";

interface AppContextValue {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  fs: FileSystemProvider;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children, fs }: { children: ReactNode; fs: FileSystemProvider }) {
  const [state, dispatch] = useReducer(appReducer, initialState);
  // Another file or project closes the document read beside the diagram; a rename of the
  // open file keeps the key.
  const { documentKey } = state;
  const closedFor = useRef(documentKey);
  useEffect(() => {
    if (closedFor.current === documentKey) return;
    closedFor.current = documentKey;
    closeDocumentFor(documentKey);
  }, [documentKey]);
  useEffect(() => closeDocument, []);
  const value = useMemo(() => ({ state, dispatch, fs }), [state, dispatch, fs]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useAppContext must be used within AppProvider");
  }
  return context;
}
