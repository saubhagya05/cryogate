"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Lot, ShakeReading } from "@/lib/types";
import { STATUS } from "@/lib/format";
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

const VERDICT_TEXT: Record<string, string> = {
  PASS: "The suspect vial settled more slowly than the frozen control: the adjuvant was not damaged.",
  FAIL: "The suspect vial settled like the frozen control: freeze damage. The lot must be destroyed.",
  INCONCLUSIVE_LOW_CONTRAST: "Not enough contrast between liquid and background. Use a dark backdrop and even light.",
  INCONCLUSIVE_CONTROL_NOT_SETTLED: "The frozen control has not settled yet. Wait a few more minutes, then retake.",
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
            <div className="eyebrow">{pooled ? "Pooled WHO Shake Test" : "WHO Shake Test · read by computer vision"}</div>
            <div className="modal-t" id="shake-t">{lot.vaccine.display_name} <span className="mono muted" style={{ fontSize: 13 }}>{lot.lot_id}</span></div>
          </div>
          <button className="x" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="modal-b">
          {!result && !pooled && (
            <>
              <div className="steps">
                <div className="step"><b>1 · CONTROL</b>Freeze one vial of the same lot overnight, then thaw it.</div>
                <div className="step"><b>2 · SHAKE</b>Shake the control and the suspect vial together for 10–15 s.</div>
                <div className="step"><b>3 · WAIT</b>Stand both upright against a dark background and let them settle.</div>
                <div className="step"><b>4 · PHOTO</b>Control on the left, suspect on the right, inside the guides.</div>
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
                    <div className="guide" style={{ left: "10%" }}><span>CONTROL · FROZEN</span></div>
                    <div className="guide" style={{ left: "60%" }}><span>TEST · SUSPECT</span></div>
                  </div>
                )
              ) : tab === "upload" ? (
                <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
                  <Upload size={22} />
                  <div style={{ marginTop: 8, fontWeight: 600 }}>Drop a photo here or click to choose</div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>Control vial in the left third, suspect vial in the right third</div>
                  <input type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
                </label>
              ) : (
                <div className="samples">
                  <button className="sample" onClick={() => pickImage("/samples/shake-pass.jpg")}>
                    <img src="/samples/shake-pass.jpg" alt="Sample photo: suspect vial still cloudy" />
                    <div>Suspect still cloudy <span className="muted" style={{ fontWeight: 500 }}>· expected PASS</span></div>
                  </button>
                  <button className="sample" onClick={() => pickImage("/samples/shake-fail.jpg")}>
                    <img src="/samples/shake-fail.jpg" alt="Sample photo: both vials settled" />
                    <div>Both settled fast <span className="muted" style={{ fontWeight: 500 }}>· expected FAIL</span></div>
                  </button>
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
                <img className="thumb" src={reading.annotated_url} alt="Annotated Shake Test photo with detected clear bands" />
              ) : preview ? <img className="thumb" src={preview} alt="Submitted photo" /> : <div />}
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  <div className="eyebrow">Verdict</div>
                  <div className="verdict" style={{ color: tone }}>{reading ? reading.verdict.replace(/_/g, " ") : (result.lot.shake_test?.passed ? "PASS" : "FAIL")}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{reading ? VERDICT_TEXT[reading.verdict] ?? reading.message : "Recorded by the pharmacist."}</div>
                </div>
                {reading && reading.settling_ratio != null && (
                  <div className="metrics">
                    <div className="fact"><div className="k">Control clear band</div><div className="v">{Math.round(Number(reading.control_clear_fraction ?? 0) * 100)}%</div></div>
                    <div className="fact"><div className="k">Suspect clear band</div><div className="v">{Math.round(Number(reading.test_clear_fraction ?? 0) * 100)}%</div></div>
                    <div className="fact"><div className="k">Settling ratio</div><div className="v">{Number(reading.settling_ratio).toFixed(2)} <span className="faint" style={{ fontSize: 11 }}>≤ 0.55</span></div></div>
                    <div className="fact"><div className="k">Turbidity kept</div><div className="v">{Number(reading.turbidity_retention ?? 0).toFixed(2)}× <span className="faint" style={{ fontSize: 11 }}>≥ 1.25</span></div></div>
                  </div>
                )}
                {result.applied ? (
                  <div className="alert info">
                    Step Functions resumed. Lot is now <b>{STATUS[result.lot.status]?.label ?? result.lot.status}</b>
                    {result.lot.status === "AWAITING_PHARMACIST_APPROVAL" ? ": a pharmacist must still sign off." : "."}
                  </div>
                ) : (
                  <div className="alert warn">The workflow stays paused: an unclear photo never changes a verdict.</div>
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
                {busy ? <><span className="spinner" /> Reading vials on Lambda…</> : <><Vial size={15} /> Analyse photo</>}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
