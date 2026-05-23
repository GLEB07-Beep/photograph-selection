import React, { useState, useCallback, useEffect, useRef } from "react";
import type { PhotoEntry, ExifData } from "./types";
import Settings, { loadShortcuts, type ShortcutConfig } from "./components/Settings";

interface PhotoWithThumb {
  entry: PhotoEntry;
  thumbnail: string | null;
}

const THEME_KEY = "photo-selector-theme";

function loadTheme(): "light" | "dark" {
  try { const v = localStorage.getItem(THEME_KEY); if (v === "dark") return "dark"; } catch {}
  return "light";
}
function saveTheme(t: "light" | "dark") { localStorage.setItem(THEME_KEY, t); }

type ViewMode = 1 | 2 | 4;

/** EXIF Orientation → 初始旋转角度 */
function orientationToDeg(orientation: number): number {
  switch (orientation) {
    case 3: return 180;
    case 6: return 90;
    case 8: return 270;
    default: return 0;
  }
}

const App: React.FC = () => {
  const [folder, setFolder] = useState<string | null>(null);
  const [photos, setPhotos] = useState<PhotoWithThumb[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [pickedSet, setPickedSet] = useState<Set<number>>(new Set());
  const [rejectedSet, setRejectedSet] = useState<Set<number>>(new Set());
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [exif, setExif] = useState<ExifData | null>(null);
  const [loading, setLoading] = useState(false);
  const [shortcuts, setShortcuts] = useState<ShortcutConfig>(loadShortcuts);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const loadingRef = useRef(false);

  // 缩放（跨照片保持）
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  // 日夜模式
  const [theme, setTheme] = useState<"light" | "dark">(loadTheme);
  // 旋转（初始值由 EXIF 决定）
  const [rotation, setRotation] = useState(0);
  // 多图模式
  const [viewMode, setViewMode] = useState<ViewMode>(1);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    saveTheme(theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "light" ? "dark" : "light"));

  const rotateCW = async () => {
    const newR = (rotation + 90) % 360;
    setRotation(newR);
    if (selectedPhoto) {
      const autoDeg = exif ? orientationToDeg(exif.orientation) : 0;
      const url = await window.electronAPI.getPreview(selectedPhoto.entry.path, autoDeg + newR);
      setPreviewUrl(url);
    }
  };
  const rotateCCW = async () => {
    const newR = (rotation - 90 + 360) % 360;
    setRotation(newR);
    if (selectedPhoto) {
      const autoDeg = exif ? orientationToDeg(exif.orientation) : 0;
      const url = await window.electronAPI.getPreview(selectedPhoto.entry.path, autoDeg + newR);
      setPreviewUrl(url);
    }
  };
  const resetRotation = async () => {
    setRotation(0);
    if (selectedPhoto) {
      const autoDeg = exif ? orientationToDeg(exif.orientation) : 0;
      const url = await window.electronAPI.getPreview(selectedPhoto.entry.path, autoDeg);
      setPreviewUrl(url);
    }
  };

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.15 : 0.15;
    setZoom((prev) => Math.max(0.1, Math.min(10, prev + delta)));
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (zoom <= 1) return;
    e.preventDefault();
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  }, [zoom, pan]);

  useEffect(() => {
    if (!dragging) return;
    const mm = (e: MouseEvent) => setPan({
      x: dragStartRef.current.panX + e.clientX - dragStartRef.current.x,
      y: dragStartRef.current.panY + e.clientY - dragStartRef.current.y,
    });
    const mu = () => setDragging(false);
    window.addEventListener("mousemove", mm);
    window.addEventListener("mouseup", mu);
    return () => { window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu); };
  }, [dragging]);

  const handleFitScreen = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const zoomTo = (level: number) => { setZoom(level); if (level <= 1) setPan({ x: 0, y: 0 }); };

  const handleSelectFolder = async () => {
    const sel = await window.electronAPI.selectFolder();
    if (!sel) return;
    setFolder(sel); setLoading(true); setSelectedIndex(-1);
    setPickedSet(new Set()); setRejectedSet(new Set());
    setPreviewUrl(null); setExif(null);

    const entries = await window.electronAPI.scanFolder(sel);
    const withThumbs: PhotoWithThumb[] = entries.map((e) => ({ entry: e, thumbnail: null }));
    setPhotos(withThumbs);

    for (let i = 0; i < entries.length; i++) {
      const thumb = await window.electronAPI.getThumbnail(entries[i].path);
      setPhotos((prev) => {
        const next = [...prev];
        if (next[i]) next[i] = { ...next[i], thumbnail: thumb };
        return next;
      });
    }
    setLoading(false);
  };

  const doPick = useCallback(async (index: number) => {
    const photo = photos[index];
    if (!photo) return;
    const isCurrentlyPicked = pickedSet.has(index);

    if (!isCurrentlyPicked && rejectedSet.has(index)) {
      await window.electronAPI.toggleReject(photo.entry.path, false);
      setRejectedSet((prev) => { const n = new Set(prev); n.delete(index); return n; });
    }
    const newPath = await window.electronAPI.togglePick(photo.entry.path, !isCurrentlyPicked);
    if (newPath) {
      setPhotos((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], entry: { ...next[index].entry, path: newPath, name: newPath.split("\\").pop()! } };
        return next;
      });
      setPickedSet((prev) => {
        const n = new Set(prev);
        isCurrentlyPicked ? n.delete(index) : n.add(index);
        return n;
      });
    }
  }, [photos, pickedSet, rejectedSet]);

  const doReject = useCallback(async (index: number) => {
    const photo = photos[index];
    if (!photo) return;
    const isCurrentlyRejected = rejectedSet.has(index);

    if (!isCurrentlyRejected && pickedSet.has(index)) {
      await window.electronAPI.togglePick(photo.entry.path, false);
      setPickedSet((prev) => { const n = new Set(prev); n.delete(index); return n; });
    }
    const newPath = await window.electronAPI.toggleReject(photo.entry.path, !isCurrentlyRejected);
    if (newPath) {
      setPhotos((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], entry: { ...next[index].entry, path: newPath, name: newPath.split("\\").pop()! } };
        return next;
      });
      setRejectedSet((prev) => {
        const n = new Set(prev);
        isCurrentlyRejected ? n.delete(index) : n.add(index);
        return n;
      });
    }
  }, [photos, pickedSet, rejectedSet]);

  const togglePick = useCallback(async (index: number) => {
    await doPick(index);
    if (viewMode === 1 && index < photos.length - 1) setSelectedIndex(index + 1);
  }, [doPick, viewMode, photos.length]);

  const toggleReject = useCallback(async (index: number) => {
    await doReject(index);
    if (viewMode === 1 && index < photos.length - 1) setSelectedIndex(index + 1);
  }, [doReject, viewMode, photos.length]);

  const handleConfirmDelete = async () => {
    const toDelete = photos.filter((_, i) => rejectedSet.has(i)).map((p) => p.entry.path);
    if (toDelete.length === 0) return;
    const result = await window.electronAPI.confirmDelete(toDelete);
    if (result.success) {
      const remaining: PhotoWithThumb[] = [];
      const newPicked = new Set<number>();
      let newIdx = 0;
      for (let i = 0; i < photos.length; i++) {
        if (!rejectedSet.has(i)) {
          remaining.push(photos[i]);
          if (pickedSet.has(i)) newPicked.add(newIdx);
          newIdx++;
        }
      }
      setPhotos(remaining); setPickedSet(newPicked); setRejectedSet(new Set());
      if (selectedIndex >= remaining.length) setSelectedIndex(remaining.length - 1);
    }
  };

  // 单图模式加载预览 + 自动应用 EXIF 方向
  useEffect(() => {
    if (selectedIndex < 0 || selectedIndex >= photos.length || viewMode !== 1) {
      if (viewMode !== 1) { setPreviewUrl(null); setExif(null); }
      return;
    }
    const photo = photos[selectedIndex];
    if (!photo) return;
    loadingRef.current = true;

    Promise.all([
      window.electronAPI.getOrientation(photo.entry.path),
      window.electronAPI.getExif(photo.entry.path),
    ]).then(async ([orient, data]) => {
      if (!loadingRef.current) return;
      const finalOrient = orient ?? data?.orientation ?? 1;
      const autoDeg = orientationToDeg(finalOrient);

      // 服务端物理旋转（自动方向），手动旋转归零
      setRotation(0);
      const url = await window.electronAPI.getPreview(photo.entry.path, autoDeg);
      if (loadingRef.current) setPreviewUrl(url);

      if (data) {
        setExif({ ...data, orientation: finalOrient });
      }
    });

    return () => { loadingRef.current = false; };
  }, [selectedIndex, photos, viewMode]);

  const multiStartIdx = viewMode === 1 ? selectedIndex : selectedIndex >= 0 ? selectedIndex - (selectedIndex % viewMode) : -1;
  const multiIndices: number[] = [];
  if (viewMode > 1 && multiStartIdx >= 0) {
    for (let i = 0; i < viewMode && multiStartIdx + i < photos.length; i++) {
      multiIndices.push(multiStartIdx + i);
    }
  }

  const multiPrev = () => { setSelectedIndex((prev) => Math.max(0, prev - viewMode)); };
  const multiNext = () => { setSelectedIndex((prev) => Math.min(photos.length - 1, prev + viewMode)); };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (photos.length === 0) return;
      const key = e.key.toUpperCase();
      const raw = e.key;

      if (raw === shortcuts.pick || key === shortcuts.pick.toUpperCase()) {
        if (selectedIndex >= 0) togglePick(selectedIndex);
        return;
      }
      if (raw === shortcuts.reject || key === shortcuts.reject.toUpperCase()) {
        if (selectedIndex >= 0) toggleReject(selectedIndex);
        return;
      }
      if (raw === shortcuts.prev || key === shortcuts.prev.toUpperCase()) {
        e.preventDefault();
        viewMode === 1 ? setSelectedIndex((p) => Math.max(0, p - 1)) : multiPrev();
        return;
      }
      if (raw === shortcuts.next || key === shortcuts.next.toUpperCase()) {
        e.preventDefault();
        viewMode === 1 ? setSelectedIndex((p) => Math.min(photos.length - 1, p + 1)) : multiNext();
        return;
      }
      if (raw === "r" || raw === "R") { if (selectedIndex >= 0) rotateCW(); return; }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [selectedIndex, photos.length, togglePick, toggleReject, shortcuts, settingsOpen, viewMode]);

  const selectedPhoto = photos[selectedIndex] ?? null;
  const isPicked = selectedIndex >= 0 && pickedSet.has(selectedIndex);
  const isRejected = selectedIndex >= 0 && rejectedSet.has(selectedIndex);

  function kd(key: string): string {
    const labels: Record<string, string> = {
      ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", " ": "空格",
    };
    return labels[key] ?? key.toUpperCase();
  }

  return (
    <>
      <header className="toolbar">
        <span className="toolbar__title">📷 照片筛选</span>
        <button className="btn btn--outline" onClick={handleSelectFolder}>📁 选择文件夹</button>
        <span className="toolbar__folder">{folder ?? "未选择文件夹"}</span>

        {photos.length > 0 && (
          <div style={{ display: "flex", gap: 2, background: "var(--color-border)", borderRadius: "var(--radius-sm)", padding: 2 }}>
            {([1, 2, 4] as ViewMode[]).map((n) => (
              <button key={n} onClick={() => setViewMode(n)} style={{
                padding: "4px 10px", border: "none", borderRadius: 3,
                cursor: "pointer", fontSize: 13, fontFamily: "inherit",
                background: viewMode === n ? "var(--color-primary)" : "transparent",
                color: viewMode === n ? "#fff" : "var(--color-text-secondary)",
              }}>
                {n === 1 ? "☐" : n === 2 ? "◫" : "⊞"} {n}张
              </button>
            ))}
          </div>
        )}

        <div className="toolbar__stats">
          <span>🟢 {pickedSet.size}</span>
          <span>🔴 {rejectedSet.size}</span>
          <span>📷 {photos.length}</span>
        </div>
        {rejectedSet.size > 0 && (
          <button className="btn btn--danger" onClick={handleConfirmDelete}>🗑️ 确认删除（{rejectedSet.size}张）</button>
        )}
        <button className="btn btn--icon" onClick={toggleTheme} title={theme === "light" ? "暗色模式" : "亮色模式"}>
          {theme === "light" ? "🌙" : "☀️"}
        </button>
        <button className="btn btn--ghost" onClick={() => setSettingsOpen(true)}>⚙️</button>
      </header>

      <div className="main">
        <aside className="grid-panel">
          <div className="grid-panel__scroll">
            {loading && photos.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--color-text-light)", fontSize: 14 }}>扫描中...</div>
            ) : photos.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--color-text-light)", fontSize: 14 }}>
                {folder ? "无 RAW 照片" : "请选择文件夹"}
              </div>
            ) : (
              photos.map((photo, i) => {
                let cls = "grid-panel__item";
                if (i === selectedIndex) cls += " grid-panel__item--selected";
                if (pickedSet.has(i)) cls += " grid-panel__item--picked";
                if (rejectedSet.has(i)) cls += " grid-panel__item--rejected";
                return (
                  <div key={i} className={cls} onClick={() => setSelectedIndex(i)}>
                    {photo.thumbnail ? (
                      <img src={photo.thumbnail} alt={photo.entry.name} loading="lazy" />
                    ) : (
                      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-text-light)", fontSize: 12 }}>
                        {photo.entry.name}
                      </div>
                    )}
                    {pickedSet.has(i) && <span className="grid-panel__item-label grid-panel__item-label--picked">精选</span>}
                    {rejectedSet.has(i) && <span className="grid-panel__item-label grid-panel__item-label--rejected">淘汰</span>}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <section className="preview-panel">
          {viewMode === 1 ? (
            <>
              <div
                className="preview-panel__image"
                style={{ position: "relative", overflow: "hidden", cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "default" }}
                onWheel={handleWheel}
                onMouseDown={handleMouseDown}
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={selectedPhoto?.entry.name ?? ""}
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                      transformOrigin: "center center",
                      transition: dragging ? "none" : "transform 0.15s ease",
                      maxWidth: zoom <= 1 ? "100%" : "none",
                      maxHeight: zoom <= 1 ? "100%" : "none",
                      objectFit: zoom <= 1 ? "contain" : undefined,
                    }}
                  />
                ) : (
                  <div className="preview-panel__empty">
                    <span className="preview-panel__empty-icon">🖼️</span>
                    {folder ? (photos.length > 0 ? "点击左侧照片开始筛选" : "无 RAW 照片") : "请先选择文件夹"}
                  </div>
                )}
                {previewUrl && (
                  <>
                    <div style={{ position: "absolute", top: 12, left: 12, display: "flex", gap: 4 }}>
                      <button onClick={rotateCCW} className="btn btn--icon" style={{ background: "rgba(0,0,0,0.5)", color: "#fff", border: "none", width: "auto", padding: "0 10px", fontSize: 13 }} title="向左旋转 90°">↺ 左转</button>
                      <button onClick={rotateCW} className="btn btn--icon" style={{ background: "rgba(0,0,0,0.5)", color: "#fff", border: "none", width: "auto", padding: "0 10px", fontSize: 13 }} title="向右旋转 90° (R)">↻ 右转</button>
                      {rotation !== (exif ? orientationToDeg(exif.orientation) : 0) && (
                        <button onClick={resetRotation} style={{ background: "rgba(255,255,255,0.2)", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", padding: "2px 8px", fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>重置</button>
                      )}
                    </div>
                    {/* 缩放预设 */}
                    <div style={{ position: "absolute", bottom: 44, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 4 }}>
                      <button onClick={handleFitScreen} style={{ padding: "2px 10px", borderRadius: 10, border: "none", cursor: "pointer", fontSize: 11, fontFamily: "inherit", fontWeight: 600, background: zoom <= 1 ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.12)", color: "#fff" }}>适应</button>
                      {[0.25, 0.5, 1, 2, 4].map((lvl) => (
                        <button key={lvl} onClick={() => zoomTo(lvl)} style={{ padding: "2px 8px", borderRadius: 10, border: "none", cursor: "pointer", fontSize: 11, fontFamily: "inherit", background: Math.abs(zoom - lvl) < 0.01 ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.12)", color: "#fff" }}>{lvl === 1 ? "100%" : `${Math.round(lvl * 100)}%`}</button>
                      ))}
                    </div>
                    <div style={{ position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 6, background: "rgba(0,0,0,0.65)", borderRadius: 20, padding: "4px 8px", backdropFilter: "blur(8px)" }}>
                      <button onClick={() => setZoom((z) => Math.max(0.1, z - 0.25))} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>−</button>
                      <button onClick={handleFitScreen} style={{ padding: "4px 10px", borderRadius: 12, border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{Math.round(zoom * 100)}%</button>
                      <button onClick={() => setZoom((z) => Math.min(10, z + 0.25))} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>+</button>
                    </div>
                  </>
                )}
              </div>

              {selectedPhoto && (
                <div style={{ display: "flex", gap: 8, padding: "8px 16px", background: "var(--color-bg)", borderTop: "1px solid var(--color-border)", flexShrink: 0 }}>
                  <button
                    className={`btn ${isPicked ? "" : "btn--primary"}`}
                    style={isPicked ? { background: "var(--color-pick)", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", padding: "6px 16px", cursor: "pointer", fontSize: 14, fontFamily: "inherit" } : {}}
                    onClick={() => togglePick(selectedIndex)}
                  >{isPicked ? "✅ 取消精选" : `⭐ 精选 (${kd(shortcuts.pick)})`}</button>
                  <button
                    className={`btn ${isRejected ? "" : "btn--outline"}`}
                    style={isRejected ? { background: "var(--color-reject)", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", padding: "6px 16px", cursor: "pointer", fontSize: 14, fontFamily: "inherit" } : {}}
                    onClick={() => toggleReject(selectedIndex)}
                  >{isRejected ? "↩️ 取消淘汰" : `❌ 淘汰 (${kd(shortcuts.reject)})`}</button>
                  <div style={{ flex: 1 }} />
                  <button className="btn btn--ghost" onClick={() => setSelectedIndex(Math.max(0, selectedIndex - 1))} disabled={selectedIndex <= 0}>←</button>
                  <button className="btn btn--ghost" onClick={() => setSelectedIndex(Math.min(photos.length - 1, selectedIndex + 1))} disabled={selectedIndex >= photos.length - 1}>→</button>
                </div>
              )}

              <div className="info-panel">
                {selectedPhoto ? (
                  <>
                    <div className="info-panel__item"><span className="info-panel__label">文件</span><span className="info-panel__value">{selectedPhoto.entry.name}</span></div>
                    {exif?.dateTaken && <div className="info-panel__item"><span className="info-panel__label">拍摄</span><span className="info-panel__value">{exif.dateTaken}</span></div>}
                    {exif?.iso != null && <div className="info-panel__item"><span className="info-panel__label">ISO</span><span className="info-panel__value">{exif.iso}</span></div>}
                    {exif?.aperture != null && <div className="info-panel__item"><span className="info-panel__label">光圈</span><span className="info-panel__value">f/{exif.aperture}</span></div>}
                    {exif?.shutterSpeed && <div className="info-panel__item"><span className="info-panel__label">快门</span><span className="info-panel__value">{exif.shutterSpeed}</span></div>}
                    {exif?.focalLength && <div className="info-panel__item"><span className="info-panel__label">焦距</span><span className="info-panel__value">{exif.focalLength}</span></div>}
                    {exif?.camera && <div className="info-panel__item"><span className="info-panel__label">相机</span><span className="info-panel__value">{exif.camera}</span></div>}
                    {exif?.lens && <div className="info-panel__item"><span className="info-panel__label">镜头</span><span className="info-panel__value">{exif.lens}</span></div>}
                    {exif?.width && exif?.height && <div className="info-panel__item"><span className="info-panel__label">尺寸</span><span className="info-panel__value">{exif.width}×{exif.height}</span></div>}
                    {exif?.orientation && exif.orientation !== 1 && (
                      <div className="info-panel__item"><span className="info-panel__label">方向</span><span className="info-panel__value">{exif.orientation === 6 ? "竖拍→" : exif.orientation === 8 ? "←竖拍" : exif.orientation === 3 ? "倒置" : "正常"}</span></div>
                    )}
                  </>
                ) : (
                  <span style={{ color: "var(--color-text-light)", fontSize: 13 }}>选中照片后显示参数</span>
                )}
              </div>
            </>
          ) : (
            <>
              <div style={{
                flex: 1, display: "grid", overflow: "auto",
                gridTemplateColumns: viewMode === 2 ? "1fr 1fr" : "1fr 1fr",
                gridTemplateRows: viewMode === 2 ? "1fr" : "1fr 1fr",
                gap: 2, background: "var(--color-preview-bg)",
                padding: 2, minHeight: 0,
              }}>
                {multiIndices.map((idx) => {
                  const photo = photos[idx];
                  const p = pickedSet.has(idx);
                  const r = rejectedSet.has(idx);
                  const borderColor = r ? "var(--color-reject)" : p ? "var(--color-pick)" : "transparent";
                  return (
                    <PhotoCard key={idx} photo={photo} index={idx}
                      isPicked={p} isRejected={r} borderColor={borderColor}
                      onPick={() => doPick(idx)} onReject={() => doReject(idx)}
                      pickKey={kd(shortcuts.pick)} rejectKey={kd(shortcuts.reject)}
                    />
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8, padding: "8px 16px", background: "var(--color-bg)", borderTop: "1px solid var(--color-border)", flexShrink: 0, alignItems: "center" }}>
                <span style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  {multiStartIdx + 1}–{Math.min(multiStartIdx + viewMode, photos.length)} / {photos.length}
                </span>
                <div style={{ flex: 1 }} />
                <button className="btn btn--ghost" onClick={multiPrev} disabled={multiStartIdx <= 0}>← 上一组</button>
                <button className="btn btn--ghost" onClick={multiNext} disabled={multiStartIdx + viewMode >= photos.length}>下一组 →</button>
              </div>
            </>
          )}
        </section>
      </div>

      <footer className="statusbar">
        <div className="statusbar__item">
          快捷键：<span className="shortcut-hint">{kd(shortcuts.pick)}</span> 精选 <span className="shortcut-hint">{kd(shortcuts.reject)}</span> 淘汰
          <span className="shortcut-hint">{kd(shortcuts.prev)} {kd(shortcuts.next)}</span> 切换 <span className="shortcut-hint">R</span> 右转
        </div>
        <div style={{ flex: 1 }} />
        <div className="statusbar__item">
          已选 <span className="statusbar__count">{pickedSet.size}</span> | 淘汰 <span className="statusbar__count">{rejectedSet.size}</span> | 共 <span className="statusbar__count">{photos.length}</span>
        </div>
      </footer>

      <Settings isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} shortcuts={shortcuts} onShortcutsChange={setShortcuts} />
    </>
  );
};

const PhotoCard: React.FC<{
  photo: PhotoWithThumb;
  index: number;
  isPicked: boolean;
  isRejected: boolean;
  borderColor: string;
  onPick: () => void;
  onReject: () => void;
  pickKey: string;
  rejectKey: string;
}> = ({ photo, index, isPicked, isRejected, borderColor, onPick, onReject, pickKey, rejectKey }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    window.electronAPI.getPreview(photo.entry.path).then(setUrl);
  }, [photo.entry.path]);

  return (
    <div style={{
      position: "relative", background: "#000",
      display: "flex", alignItems: "center", justifyContent: "center",
      border: `3px solid ${borderColor}`, overflow: "hidden",
    }}>
      {url ? (
        <img src={url} alt={photo.entry.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      ) : (
        <span style={{ color: "#666", fontSize: 13 }}>{photo.entry.name}</span>
      )}
      <div style={{
        position: "absolute", top: 4, left: 8,
        color: "#fff", fontSize: 11,
        background: "rgba(0,0,0,0.5)", padding: "2px 6px", borderRadius: 3,
        maxWidth: "90%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
      }}>
        {isPicked && "⭐ "}{isRejected && "❌ "}{photo.entry.name}
      </div>
      <div style={{
        position: "absolute", bottom: 8, left: "50%", transform: "translateX(-50%)",
        display: "flex", gap: 6,
      }}>
        <button onClick={onPick} style={{
          padding: "4px 12px", border: "none", borderRadius: 4,
          background: isPicked ? "var(--color-pick)" : "rgba(255,255,255,0.85)",
          color: isPicked ? "#fff" : "#333",
          fontSize: 12, cursor: "pointer", fontFamily: "inherit", fontWeight: 600,
        }}>
          {isPicked ? "✓ 精选" : `⭐ 精选 (${pickKey})`}
        </button>
        <button onClick={onReject} style={{
          padding: "4px 12px", border: "none", borderRadius: 4,
          background: isRejected ? "var(--color-reject)" : "rgba(255,255,255,0.85)",
          color: isRejected ? "#fff" : "#333",
          fontSize: 12, cursor: "pointer", fontFamily: "inherit", fontWeight: 600,
        }}>
          {isRejected ? "✓ 淘汰" : `❌ 淘汰 (${rejectKey})`}
        </button>
      </div>
    </div>
  );
};

export default App;





