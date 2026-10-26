import { useCallback, useEffect, useRef, useState } from "react";

export function useSpeech() {
  const supported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [status, setStatus] = useState<"idle" | "speaking" | "paused">("idle");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(() => {
    if (!supported) return;
    const sync = () =>
      setVoices(
        window.speechSynthesis
          .getVoices()
          .filter((v) => /^ja(?:-|_)/i.test(v.lang)),
      );
    sync();
    window.speechSynthesis.addEventListener("voiceschanged", sync);
    return () => {
      generation.current++;
      window.speechSynthesis.cancel();
      window.speechSynthesis.removeEventListener("voiceschanged", sync);
    };
  }, [supported]);
  const stop = useCallback(() => {
    generation.current++;
    if (supported) window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setStatus("idle");
  }, [supported]);
  const speak = useCallback(
    (text: string, rate: number, done?: () => void) => {
      stop();
      setError("");
      if (!supported) {
        setError("当前浏览器不支持朗读，可以换用 Chrome 或 Safari。");
        return;
      }
      const available = window.speechSynthesis
        .getVoices()
        .filter((v) => /^ja(?:-|_)/i.test(v.lang));
      if (!available.length) {
        setError(
          "设备尚未提供日语语音。请在系统语音设置中添加日语，或换一台设备再试。你仍可以看稿练习。",
        );
        return;
      }
      const current = generation.current;
      const voice = available.find((v) => v.localService) ?? available[0];
      // Small utterances avoid long-text limits, while cancellation guards late events.
      const chunks = text.match(
        /[^。！？!?\n]+[。！？!?\n]?|[。！？!?\n]/g,
      ) ?? [text];
      let index = 0;
      const next = () => {
        if (generation.current !== current) return;
        if (index >= chunks.length) {
          setStatus("idle");
          utteranceRef.current = null;
          done?.();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunks[index++]);
        utteranceRef.current = utterance;
        utterance.lang = "ja-JP";
        utterance.voice = voice;
        utterance.rate = rate;
        utterance.onstart = () => {
          if (generation.current === current) setStatus("speaking");
        };
        utterance.onend = next;
        utterance.onerror = (event) => {
          if (generation.current !== current) return;
          setStatus("idle");
          if (!["interrupted", "canceled"].includes(event.error))
            setError("这次朗读未能完成，请点击重播，或检查设备的日语语音。");
        };
        setStatus("speaking");
        window.speechSynthesis.speak(utterance);
      };
      next();
    },
    [stop, supported],
  );
  const togglePause = () => {
    if (!supported) return;
    if (status === "paused") {
      window.speechSynthesis.resume();
      setStatus("speaking");
    } else if (status === "speaking") {
      window.speechSynthesis.pause();
      setStatus("paused");
    }
  };
  return { supported, voices, status, error, speak, stop, togglePause };
}
