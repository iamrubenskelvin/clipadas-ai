import { useCallback, useEffect, useState } from "react";
import { loadWatermarkImage } from "@/lib/clipadas-store";

/** The decoded private watermark image for a storage path (null while loading or when none is set). */
export function useWatermarkImage(path: string | null) {
  const [state, setState] = useState<{ path: string | null; image: HTMLImageElement | null; error: string | null }>({ path: null, image: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (!path) { setState({ path: null, image: null, error: null }); return; }
    let alive = true;
    setState({ path, image: null, error: null });
    loadWatermarkImage(path).then((image) => { if (alive) setState({ path, image, error: null }); }, (failure: unknown) => { if (alive) setState({ path, image: null, error: failure instanceof Error ? failure.message : "Imagem indisponível." }); });
    return () => { alive = false; };
  }, [path, attempt]);
  return { ...(state.path === path ? state : { path, image: null, error: null }), retry };
}
