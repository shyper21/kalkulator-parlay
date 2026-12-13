"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  ImagePlus,
  Loader2,
  ScanLine,
  Sparkles,
  X,
} from "lucide-react";
import type { ParsedTicket } from "@/lib/parlay";
import { STATUS_OPTIONS } from "@/lib/parlay";
import { parseParlaySlipText } from "@/lib/parlayParser";
import { blobToDataUrl, preprocessImageForOcr } from "@/lib/imagePreprocess";

interface BillScannerProps {
  onApplyTicket: (ticket: ParsedTicket) => void;
}

export function BillScanner({ onApplyTicket }: BillScannerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"image" | "text">("image");
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [parsedTicket, setParsedTicket] = useState<ParsedTicket | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [aiProvider, setAiProvider] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/ocr")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.aiAvailable && data?.provider) {
          setAiProvider(data.provider);
        }
      })
      .catch(() => {});
  }, []);

  const processImageFile = useCallback(async (file: Blob) => {
    setErrorMsg(null);
    setParsedTicket(null);
    setScanning(true);
    setProgress(10);
    setProgressLabel("Menyiapkan gambar bill...");

    try {
      const originalDataUrl = await blobToDataUrl(file);
      setPreviewUrl(originalDataUrl);

      // 1. Try server-side AI Vision if configured on Vercel
      setProgress(22);
      setProgressLabel("Memeriksa mesin AI Vision...");
      const apiRes = await fetch("/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl: originalDataUrl }),
      });

      if (apiRes.ok) {
        const json = await apiRes.json();
        if (!json.fallbackToClientOcr && json.ticket) {
          setProgress(100);
          setProgressLabel("Selesai dipindai dengan AI Vision!");
          setParsedTicket(json.ticket as ParsedTicket);
          setScanning(false);
          return;
        }
      }

      // 2. Fallback: High-contrast 3x upscaled local Tesseract OCR in browser (100% free!)
      setProgress(30);
      setProgressLabel("Meningkatkan ketajaman gambar (3x upscale)...");
      const enhancedDataUrl = await preprocessImageForOcr(file);

      setProgress(42);
      setProgressLabel("Memuat mesin OCR lokal (Tesseract)...");
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        logger: (m) => {
          if (m.status === "recognizing text" && typeof m.progress === "number") {
            const pct = Math.round(45 + m.progress * 50);
            setProgress(pct);
            setProgressLabel(`Membaca teks & angka odds (${Math.round(m.progress * 100)}%)...`);
          }
        },
      });

      const {
        data: { text },
      } = await worker.recognize(enhancedDataUrl);
      await worker.terminate();

      setProgress(98);
      setProgressLabel("Mengekstrak partai, odds & nilai bet...");
      const parsed = parseParlaySlipText(text, "tesseract");
      setParsedTicket(parsed);
      setProgress(100);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat memindai gambar bill."
      );
    } finally {
      setScanning(false);
    }
  }, []);

  // Global Ctrl+V paste screenshot support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            setMode("image");
            processImageFile(blob);
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [processImageFile]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      processImageFile(file);
    }
  };

  const handleParseManualText = () => {
    if (!pastedText.trim()) return;
    setErrorMsg(null);
    setPreviewUrl(null);
    const parsed = parseParlaySlipText(pastedText, "tesseract");
    setParsedTicket(parsed);
  };

  const handleApply = () => {
    if (!parsedTicket) return;
    onApplyTicket(parsedTicket);
    setParsedTicket(null);
  };

  return (
    <section className="card" aria-label="Scan Foto Bill Tiket Parlay">
      <div className="scanner-header">
        <div className="scanner-title-row">
          <div className="icon-badge">
            <ScanLine size={20} />
          </div>
          <div>
            <h2 className="card-title">Scan Foto Bill Tiket Parlay (Auto OCR)</h2>
            <p className="card-subtitle">
              {aiProvider
                ? `Mode AI Vision (${aiProvider.toUpperCase()}) aktif • Mendukung screenshot & foto HP.`
                : "OCR lokal gratis aktif (otomatis upscale & deteksi format SBOBET/SABA/CMD)."}
            </p>
          </div>
        </div>

        <div className="segmented" role="tablist" aria-label="Metode scan">
          <button
            type="button"
            className={`segmented-btn ${mode === "image" ? "active" : ""}`}
            onClick={() => setMode("image")}
          >
            Foto / Screenshot
          </button>
          <button
            type="button"
            className={`segmented-btn ${mode === "text" ? "active" : ""}`}
            onClick={() => setMode("text")}
          >
            Tempel Teks
          </button>
        </div>
      </div>

      {mode === "image" ? (
        <div
          className={`dropzone ${dragging ? "dragging" : ""}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              fileInputRef.current?.click();
            }
          }}
        >
          <div className="dropzone-info">
            <div className="icon-badge" style={{ width: 40, height: 40 }}>
              <ImagePlus size={19} />
            </div>
            <div>
              <div className="dropzone-title">
                Klik untuk upload foto bill, tarik gambar ke sini, atau tekan Ctrl+V
              </div>
              <div className="dropzone-hint">
                Mendukung JPG, PNG, WebP • Otomatis membaca Nilai Bet, Nama Tim, Pasaran, Odds &amp; Status
              </div>
            </div>
          </div>

          <span className="btn btn-secondary btn-sm">
            <Camera size={14} />
            Pilih Foto Bill
          </span>

          <input
            ref={fileInputRef}
            id="bill-file-input"
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <textarea
            className="paste-area"
            placeholder="Tempel teks salinan tiket parlay di sini (contoh: Taruhan: 50.00, Tim A -vs- Tim B, @2.04 Berjalan)..."
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
          />
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleParseManualText}
              disabled={!pastedText.trim()}
            >
              <ClipboardPaste size={14} />
              Ekstrak Teks Tiket
            </button>
          </div>
        </div>
      )}

      {scanning && (
        <div className="progress-box">
          <div className="progress-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Loader2 size={15} className="spin" />
              {progressLabel}
            </span>
            <span className="mono">{progress}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="warning-box" style={{ marginTop: 12 }}>
          {errorMsg}
        </div>
      )}

      {parsedTicket && !scanning && (
        <div className="ocr-preview">
          <div className="ocr-preview-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CheckCircle2 size={17} style={{ color: "var(--success)" }} />
              <span style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                Terdeteksi {parsedTicket.legs.length} Partai
                {parsedTicket.ticketNo ? ` • ${parsedTicket.ticketNo}` : ""}
              </span>
              <span className="meta-pill accent">
                {parsedTicket.engine === "tesseract" ? (
                  <FileText size={11} style={{ display: "inline", marginRight: 4 }} />
                ) : (
                  <Sparkles size={11} style={{ display: "inline", marginRight: 4 }} />
                )}
                {parsedTicket.engine === "tesseract"
                  ? "OCR Lokal"
                  : `AI ${parsedTicket.engine.toUpperCase()}`}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setParsedTicket(null)}
              aria-label="Tutup hasil OCR"
            >
              <X size={14} />
              Tutup
            </button>
          </div>

          {parsedTicket.warnings.length > 0 && (
            <div className="warning-box">
              {parsedTicket.warnings.map((w, idx) => (
                <div key={idx}>• {w}</div>
              ))}
            </div>
          )}

          <div className={previewUrl ? "ocr-preview-grid" : ""}>
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Preview bill tiket parlay"
                className="ocr-thumb"
              />
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {parsedTicket.stake !== undefined && (
                  <span className="meta-pill">
                    Taruhan: <strong className="mono">{parsedTicket.stake}</strong>
                  </span>
                )}
                {parsedTicket.statedOdds !== undefined && (
                  <span className="meta-pill">
                    Odds Tiket: <strong className="mono">{parsedTicket.statedOdds}</strong>
                  </span>
                )}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {parsedTicket.legs.map((leg, i) => {
                  const statusLabel =
                    STATUS_OPTIONS.find((s) => s.id === leg.status)?.shortLabel ||
                    leg.status;
                  return (
                    <div key={i} className="ocr-leg-row">
                      <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <strong>{i + 1}.</strong>{" "}
                        {leg.name || `Partai ${i + 1}`}
                        {leg.pick ? ` (${leg.pick}${leg.line !== null && leg.line !== undefined ? ` ${leg.line}` : ""})` : ""}
                      </div>
                      <span className="mono" style={{ fontWeight: 700, color: "var(--primary)", flexShrink: 0 }}>
                        @{leg.odds} · {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  id="btn-apply-ocr"
                  className="btn btn-primary"
                  onClick={handleApply}
                  disabled={parsedTicket.legs.length === 0}
                >
                  Terapkan ke Kalkulator
                </button>
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  Semua angka &amp; status tetap bisa diedit manual kapan saja.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
