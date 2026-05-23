import React, { useState, useEffect, useCallback } from "react";

export interface ShortcutConfig {
  pick: string;
  reject: string;
  prev: string;
  next: string;
}

const DEFAULT_SHORTCUTS: ShortcutConfig = {
  pick: "P",
  reject: "X",
  prev: "ArrowLeft",
  next: "ArrowRight",
};

const STORAGE_KEY = "photo-selector-shortcuts";

function loadShortcuts(): ShortcutConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SHORTCUTS, ...parsed };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_SHORTCUTS };
}

function saveShortcuts(config: ShortcutConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  shortcuts: ShortcutConfig;
  onShortcutsChange: (config: ShortcutConfig) => void;
}

const KEY_LABELS: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  " ": "空格",
  Enter: "回车",
  Escape: "Esc",
  Tab: "Tab",
};

function keyToDisplay(key: string): string {
  return KEY_LABELS[key] ?? key.toUpperCase();
}

const Settings: React.FC<Props> = ({ isOpen, onClose, shortcuts, onShortcutsChange }) => {
  const [listening, setListening] = useState<string | null>(null);

  const startListening = useCallback((action: string) => {
    setListening(action);
  }, []);

  useEffect(() => {
    if (!listening) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const key = e.key;
      // 跳过功能键单独使用
      if (["Control", "Alt", "Shift", "Meta"].includes(key)) return;

      const newConfig = { ...shortcuts, [listening]: key };
      onShortcutsChange(newConfig);
      saveShortcuts(newConfig);
      setListening(null);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [listening, shortcuts, onShortcutsChange]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.3)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1000,
    }} onClick={onClose}>
      <div style={{
        background: "#fff",
        borderRadius: "var(--radius-lg)",
        padding: 24,
        minWidth: 400,
        maxWidth: 480,
        boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
      }} onClick={(e) => e.stopPropagation()}>
        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
        }}>
          <h2 style={{ fontSize: 18, color: "var(--color-primary-dark)" }}>⚙️ 快捷键设置</h2>
          <button
            className="btn btn--ghost"
            onClick={onClose}
            style={{ fontSize: 18 }}
          >
            ✕
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {[
            { key: "pick", label: "精选", desc: "标记当前照片为精选" },
            { key: "reject", label: "淘汰", desc: "标记当前照片为淘汰" },
            { key: "prev", label: "上一张", desc: "切换到上一张照片" },
            { key: "next", label: "下一张", desc: "切换到下一张照片" },
          ].map((item) => (
            <div key={item.key} style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 12px",
              background: "var(--color-bg)",
              borderRadius: "var(--radius-sm)",
            }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{item.label}</div>
                <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{item.desc}</div>
              </div>
              <button
                className="btn btn--outline"
                style={{
                  minWidth: 80,
                  fontFamily: "Consolas, monospace",
                  fontSize: 16,
                  fontWeight: 600,
                  borderColor: listening === item.key ? "var(--color-primary)" : undefined,
                  color: listening === item.key ? "var(--color-primary)" : undefined,
                }}
                onClick={() => startListening(item.key)}
              >
                {listening === item.key
                  ? "按下按键..."
                  : keyToDisplay(shortcuts[item.key as keyof ShortcutConfig])
                }
              </button>
            </div>
          ))}
        </div>

        <div style={{
          marginTop: 16,
          fontSize: 12,
          color: "var(--color-text-light)",
          textAlign: "center",
        }}>
          点击按键后按下新快捷键即可绑定
        </div>
      </div>
    </div>
  );
};

export { loadShortcuts, saveShortcuts, DEFAULT_SHORTCUTS };
export default Settings;
