import { useEffect, useSyncExternalStore } from "react";
import { LibraryController } from "../lib/library-controller";
import { IndexedLibraryStorage } from "../lib/library-storage";
import { connectDriveAccount, disconnectGoogle } from "../lib/google";
import { GoogleDriveLibrary } from "../lib/drive-library";

export const library = new LibraryController(new IndexedLibraryStorage());
if (import.meta.hot) import.meta.hot.dispose(() => library.dispose());
export function useLibrary() {
  const state = useSyncExternalStore(library.subscribe, library.getSnapshot);
  useEffect(() => {
    void library.start();
    const refresh = () => {
      if (
        library.getSnapshot().connected &&
        Date.now() - library.getSnapshot().lastChecked > 30000
      )
        void library.sync(true);
    };
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [library]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (
        state.saving ||
        state.records.some((r) => r.revision !== r.savedRevision)
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.saving, state.records]);
  return {
    state,
    controller: library,
    connect: () =>
      library.connect(async (signal) => {
        disconnectGoogle();
        const { account, transport } = await connectDriveAccount(signal);
        const drive = await new GoogleDriveLibrary(transport).initialize();
        return { account, drive };
      }),
  };
}
