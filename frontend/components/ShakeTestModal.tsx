"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Lot, ShakeReading } from "@/lib/types";
import { PLAIN, vaccineName } from "@/lib/format";
import { Camera, Check, ImageIco, Upload, Vial, X } from "./icons";

type Tab = "camera" | "upload" | "sample";
const MAX_W = 1600;

/** Draw any image source onto a canvas no wider than MAX_W and return base64 JPEG (no data: prefix). */
function toJpegB64(src: CanvasImageSource, w: number, h: number): string {
  const scale = Math.min(1, MAX_W / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Could not read that image."));
    img.src = url;
  });
}

// Real phone photos of the Shake Test stand-in (chalk = frozen vial, milk = vial that was never frozen).
const SAMPLES = [
  { src: "/samples/shake-pass.jpg", label: "Box vial still cloudy", hint: "should pass", alt: "Real photo after 5 minutes: frozen vial clear, box vial still cloudy" },
  { src: "/samples/shake-fail.jpg", label: "Both cleared", hint: "should fail", alt: "Real photo after 5 minutes: both vials cleared" },
  { src: "/samples/shake-early.jpg", label: "Just shaken", hint: "too early", alt: "Real photo right after shaking: both vials still cloudy" },
];

const pct = (v: unknown) => `${Math.round(Number(v ?? 0) * 100)}%`;
const gap = (r: ShakeReading) => {
  const d = Math.round((Number(r.test_cloudiness ?? 0) - Number(r.control_cloudiness ?? 0)) * 100);
  return d > 0 ? `+${d}` : `${d}`;
};

const VERDICT_TITLE: Record<string, string> = {
  PASS: "Passed",
  FAIL: "Failed",
  INCONCLUSIVE_CONTROL_NOT_SETTLED: "Too early to tell",
  INCONCLUSIVE_BORDERLINE: "Too close to call",
};

const VERDICT_TEXT: Record<string, string> = {
  PASS: "The vial from the box stayed cloudy while the frozen one cleared, so it was not damaged by freezing.",
  FAIL: "The vial from the box cleared just like the frozen one: it was damaged by freezing and must be destroyed.",
  INCONCLUSIVE_LOW_CONTRAST: "Not enough contrast between liquid and background. Use a dark backdrop and even light.",
  INCONCLUSIVE_CONTROL_NOT_SETTLED: "Too early to tell: the frozen vial hasn't settled yet. Wait a few minutes, then take another photo.",
  INCONCLUSIVE_BORDERLINE: "Too close to call. Wait two minutes and take another photo.",
  INCONCLUSIVE_NO_VIAL: "Couldn't find both vials. Frozen one in the left box, the vial from the box in the right box.",
  INCONCLUSIVE_BAD_IMAGE: "The photo could not be read. Retake it with both vials inside the guides.",
};

export default function ShakeTestModal({ sid, lot, onClose, onDone }: {
  sid: string;
  lot: Lot;
  onClose: () => void;
  onDone: () => void;
}) {
  const pooled = lot.status === "AWAITING_POOLED_SHAKE_TEST";
  const [tab, setTab] = useState<Tab>("sample");
  const [preview, setPreview] = useState<string | null>(null);
  const [b64, setB64] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ reading: ShakeReading | null; applied: boolean; lot: Lot } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [aspect, setAspect] = useState("4 / 3");
  const [camErr, setCamErr] = useState<string | null>(null);

  const stopCam = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    if (tab !== "camera" || preview || pooled) return stopCam;
    let cancelled = false;
    setCamErr(null);
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1600 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch((e: Error) => setCamErr(e.name === "NotAllowedError" ? "Camera permission was denied." : "No camera available on this device."));
    return () => { cancelled = true; stopCam(); };
  }, [tab, preview, pooled, stopCam]);

  useEffect(() => {
    if (!pooled) api.warm();
  }, [pooled]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const data = toJpegB64(v, v.videoWidth, v.videoHeight);
    setB64(data);
    setPreview(`data:image/jpeg;base64,${data}`);
    stopCam();
  };

  const pickImage = async (url: string) => {
    setErr(null);
    try {
      const img = await loadImage(url);
      const data = toJpegB64(img, img.naturalWidth, img.naturalHeight);
      setB64(data);
      setPreview(`data:image/jpeg;base64,${data}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return setErr("Choose a photo (JPEG or PNG).");
    const url = URL.createObjectURL(f);
    pickImage(url).finally(() => URL.revokeObjectURL(url));
  };

  const submit = async () => {
    if (!b64) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.shakeTestPhoto(sid, lot.lot_id, b64);
      setResult(r);
      if (r.applied) onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitPooled = async (verdict: "PASS" | "FAIL") => {
    setBusy(true); setErr(null);
    try {
      const r = await api.shakeTestPooled(sid, lot.lot_id, verdict);
      setResult(r);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const retake = () => { setResult(null); setPreview(null); setB64(null); setErr(null); };
  const reading = result?.reading;
  const tone = reading?.verdict === "PASS" ? "var(--safe)" : reading?.verdict === "FAIL" ? "var(--danger)" : "var(--warn)";

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="shake-t">
        <div className="modal-h">
          <div>
            <div className="eyebrow">{pooled ? "Pooled Shake Test" : "Shake Test · the computer reads your photo"}</div>
            <div className="modal-t" id="shake-t">{vaccineName(lot.vaccine_code)} <span className="faint" style={{ fontSize: 14, fontWeight: 500 }}>{lot.doses} doses</span></div>
          </div>
          <button className="x" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="modal-b">
          {!result && !pooled && (
            <>
              <div className="steps">
                <div className="step"><b>1 · FREEZE ONE</b>Freeze one vial of the same batch on purpose, then let it thaw.</div>
                <div className="step"><b>2 · SHAKE</b>Shake it and a vial from the box together for 10–15 seconds.</div>
                <div className="step"><b>3 · WAIT</b>Stand both on something dark. Wait about 10 minutes.</div>
                <div className="step"><b>4 · PHOTO</b>Frozen vial on the left, the box&apos;s vial on the right.</div>
              </div>

              <div className="tabs" role="tablist">
                <button className={tab === "sample" ? "on" : ""} onClick={() => { setTab("sample"); retake(); }}><ImageIco size={14} /> Sample photos</button>
                <button className={tab === "camera" ? "on" : ""} onClick={() => { setTab("camera"); retake(); }}><Camera size={14} /> Camera</button>
                <button className={tab === "upload" ? "on" : ""} onClick={() => { setTab("upload"); retake(); }}><Upload size={14} /> Upload</button>
              </div>

              {preview ? (
                <div className="stage" style={{ aspectRatio: "auto" }}>
                  <img src={preview} alt="Photo to analyse" style={{ objectFit: "contain", maxHeight: 440 }} />
                </div>
              ) : tab === "camera" ? (
                camErr ? <div className="alert warn">{camErr} Use a sample or upload a photo instead.</div> : (
                  <div className="stage" style={{ aspectRatio: aspect }}>
                    <video ref={video} autoPlay playsInline muted
                      onLoadedMetadata={(e) => setAspect(`${e.currentTarget.videoWidth} / ${e.currentTarget.videoHeight}`)} />
                    <div className="guide" style={{ left: "10%" }}><span>FROZEN VIAL</span></div>
                    <div className="guide" style={{ left: "60%" }}><span>VIAL FROM THE BOX</span></div>
                  </div>
                )
              ) : tab === "upload" ? (
                <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
                  <Upload size={22} />
                  <div style={{ marginTop: 8, fontWeight: 600 }}>Drop a photo here or click to choose</div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>Frozen vial on the left, vial from the box on the right, dark background</div>
                  <input type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
                </label>
              ) : (
                <div className="samples">
                  {SAMPLES.map((x) => (
                    <button key={x.src} className="sample" onClick={() => pickImage(x.src)}>
                      <img src={x.src} alt={x.alt} />
                      <div>{x.label} <span className="muted" style={{ fontWeight: 500 }}>· {x.hint}</span></div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {!result && pooled && (
            <>
              <div className="alert info">
                These are single-dose 0.5 mL vials: too little liquid to read from a photo. Pool the contents of several
                suspect vials into one clear tube, do the same with frozen controls, run the Shake Test side by side, then record what you saw.
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <button className="btn block" style={{ height: 64, borderColor: "rgba(52,211,153,0.4)", color: "var(--safe)" }} disabled={busy} onClick={() => submitPooled("PASS")}>
                  <Check size={18} /> Suspect settled slower: PASS
                </button>
                <button className="btn block" style={{ height: 64, borderColor: "rgba(251,113,133,0.4)", color: "var(--danger)" }} disabled={busy} onClick={() => submitPooled("FAIL")}>
                  <X size={18} /> Settled like control: FAIL
                </button>
              </div>
            </>
          )}

          {result && (
            <div className="result">
              {reading?.annotated_url ? (
                <img className="thumb" src={reading.annotated_url} alt="Shake Test photo marked with the parts of each vial the computer measured" />
              ) : preview ? <img className="thumb" src={preview} alt="Submitted photo" /> : <div />}
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  <div className="eyebrow">Verdict</div>
                  <div className="verdict" style={{ color: tone }}>{reading ? VERDICT_TITLE[reading.verdict] ?? "Retake the photo" : (result.lot.shake_test?.passed ? "Passed" : "Failed")}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{reading ? VERDICT_TEXT[reading.verdict] ?? reading.message : "Recorded by the pharmacist."}</div>
                </div>
                {reading && reading.control_cloudiness != null && (
                  <div className="metrics">
                    <div className="fact"><div className="k">Frozen vial: cloudiness</div><div className="v">{pct(reading.control_cloudiness)}</div></div>
                    <div className="fact"><div className="k">Box vial: cloudiness</div><div className="v">{pct(reading.test_cloudiness)}</div></div>
                    <div className="fact" style={{ gridColumn: "1 / -1" }}><div className="k">Difference</div><div className="v">
                      {gap(reading)} points <span className="faint" style={{ fontSize: 11 }}>pass needs 25 or more · fail is 12 or less</span>
                    </div></div>
                  </div>
                )}
                {result.applied ? (
                  <div className="alert info">
                    Saved, and the workflow on AWS carried on. {vaccineName(result.lot.vaccine_code)} is now: <b>{PLAIN[result.lot.status]?.title ?? result.lot.status}</b>.
                  </div>
                ) : (
                  <div className="alert warn">Nothing was changed: an unclear photo never decides anything. Retake it.</div>
                )}
              </div>
            </div>
          )}

          {err && <div className="alert danger">{err}</div>}
        </div>

        <div className="modal-f">
          {result ? (
            result.applied ? <button className="btn primary" onClick={onClose}>Done</button>
              : <><button className="btn ghost" onClick={onClose}>Close</button><button className="btn primary" onClick={retake}>Retake photo</button></>
          ) : pooled ? (
            <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
          ) : (
            <>
              {preview && <button className="btn ghost" onClick={retake} disabled={busy}>Retake</button>}
              {tab === "camera" && !preview && !camErr && <button className="btn" onClick={capture}><Camera size={15} /> Capture</button>}
              <button className="btn primary" disabled={!b64 || busy} onClick={submit}>
                {busy ? <><span className="spinner" /> Reading the photo…</> : <><Vial size={15} /> Read this photo</>}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
