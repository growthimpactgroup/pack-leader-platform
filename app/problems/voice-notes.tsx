"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// Records Frances's voice and turns it into text in the box, live, using the
// browser's own speech recognition (Chrome, Edge and Safari). She can also
// just type, or fix the words before sending.

type Rec = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

export function VoiceNotes({ name }: { name: string }) {
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [recording, setRecording] = useState(false);
  // Known only in the browser; assume yes while rendering on the server.
  const hasSpeech = useSyncExternalStore(
    () => () => {},
    () => "SpeechRecognition" in window || "webkitSpeechRecognition" in window,
    () => true,
  );
  const [blocked, setBlocked] = useState(false);
  const supported = hasSpeech && !blocked;
  const [problem, setProblem] = useState("");
  const rec = useRef<Rec | null>(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  function start() {
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return setBlocked(true);
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-US";
    r.onresult = (e) => {
      let finals = "";
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finals += res[0].transcript;
        else live += res[0].transcript;
      }
      if (finals) setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${finals.trim()}`);
      setInterim(live);
    };
    r.onerror = (e) => setProblem(e.error === "not-allowed" ? "The browser blocked the microphone. Allow it in the address bar, then try again." : `Recording stopped (${e.error}).`);
    r.onend = () => {
      setRecording(false);
      setInterim("");
    };
    setProblem("");
    setSeconds(0);
    rec.current = r;
    r.start();
    setRecording(true);
  }

  function stop() {
    rec.current?.stop();
  }

  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {supported &&
          (recording ? (
            <button type="button" onClick={stop} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-3 text-base font-bold text-white hover:bg-rose-700">
              <span className="h-3 w-3 animate-pulse rounded-sm bg-white" /> Stop recording ({mmss})
            </button>
          ) : (
            <button type="button" onClick={start} className="inline-flex items-center gap-2 rounded-lg bg-rose-50 px-5 py-3 text-base font-bold text-rose-700 ring-1 ring-rose-300 hover:bg-rose-100">
              <span className="h-3 w-3 rounded-full bg-rose-600" /> {text ? "Record more" : "Record your notes"}
            </button>
          ))}
        <span className="text-sm text-slate-600">
          {supported ? "Talk through what you’d change. Your words appear below; fix anything before sending." : "Voice recording needs Chrome, Edge or Safari. You can type your notes instead."}
        </span>
      </div>
      {problem && <p className="text-sm font-semibold text-rose-700">{problem}</p>}
      <textarea
        name={name}
        value={recording && interim ? `${text}${text ? " " : ""}${interim}` : text}
        onChange={(e) => setText(e.target.value)}
        readOnly={recording}
        rows={4}
        className="input"
        placeholder="e.g. Make the opening warmer, cut the second section, and end on the holiday booking point."
      />
    </div>
  );
}
