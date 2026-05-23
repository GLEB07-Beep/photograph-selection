import { app, BrowserWindow, ipcMain, dialog, shell } from "electron";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import exifr from "exifr";

let mainWindow: BrowserWindow | null = null;

const cacheDir = path.join(app.getPath("userData"), "thumbnails");
const PICK_PREFIX = "PICK_";
const REJECT_PREFIX = "REJECT_";

function ensureCacheDir() {
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
}

const RAW_EXTENSIONS = new Set([".arw", ".srf", ".sr2"]);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: "照片筛选",
    backgroundColor: "#F0F7FF",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

app.whenReady().then(() => {
  ensureCacheDir();
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// ============================================================
//  纯 JavaScript TIFF/ARW 解析器
// ============================================================

interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  value: number | Buffer;
}

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8,
  6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8,
};

function readUint16(buf: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buf.readUInt16LE(offset) : buf.readUInt16BE(offset);
}

function readUint32(buf: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);
}

function parseIFD(buf: Buffer, offset: number, littleEndian: boolean): TiffEntry[] {
  const numEntries = readUint16(buf, offset, littleEndian);
  const entries: TiffEntry[] = [];
  let pos = offset + 2;

  for (let i = 0; i < numEntries; i++) {
    const tag = readUint16(buf, pos, littleEndian);
    const type = readUint16(buf, pos + 2, littleEndian);
    const count = readUint32(buf, pos + 4, littleEndian);
    const typeSize = TIFF_TYPE_SIZES[type] ?? 1;
    const totalBytes = typeSize * count;

    let value: number | Buffer;
    if (totalBytes <= 4) {
      value = readUint32(buf, pos + 8, littleEndian);
      if (type === 3 && count === 1) {
        value = value & 0xFFFF;
      }
    } else {
      const dataOffset = readUint32(buf, pos + 8, littleEndian);
      value = buf.subarray(dataOffset, dataOffset + totalBytes);
    }

    entries.push({ tag, type, count, value });
    pos += 12;
  }

  return entries;
}

function findEntry(entries: TiffEntry[], tag: number): TiffEntry | undefined {
  return entries.find((e) => e.tag === tag);
}

/** 从 ARW/TIFF 中提取全分辨率 JPEG */
function extractJpegFromTiff(buf: Buffer): Buffer | null {
  if (buf.length < 8) return null;

  const bom = buf.toString("ascii", 0, 2);
  let littleEndian: boolean;
  if (bom === "II") littleEndian = true;
  else if (bom === "MM") littleEndian = false;
  else return null;

  const magic = readUint16(buf, 2, littleEndian);
  if (magic !== 0x002A) return null;

  let ifdOffset = readUint32(buf, 4, littleEndian);

  while (ifdOffset > 0 && ifdOffset < buf.length - 2) {
    const entries = parseIFD(buf, ifdOffset, littleEndian);
    const compression = findEntry(entries, 0x0103);
    const stripOffsets = findEntry(entries, 0x0111);
    const stripByteCounts = findEntry(entries, 0x0117);

    if (compression && stripOffsets && stripByteCounts) {
      const compVal = typeof compression.value === "number" ? compression.value : 0;
      if (compVal === 6 || compVal === 7 || compVal === 32767) {
        const offsets: number[] = [];
        const counts: number[] = [];

        if (Buffer.isBuffer(stripOffsets.value)) {
          const bufVal = stripOffsets.value as Buffer;
          for (let i = 0; i < stripOffsets.count; i++) {
            offsets.push(readUint32(bufVal, i * 4, littleEndian));
          }
        } else if (stripOffsets.count === 1) {
          offsets.push(stripOffsets.value as number);
        }

        if (Buffer.isBuffer(stripByteCounts.value)) {
          const bufVal = stripByteCounts.value as Buffer;
          for (let i = 0; i < stripByteCounts.count; i++) {
            counts.push(readUint32(bufVal, i * 4, littleEndian));
          }
        } else if (stripByteCounts.count === 1) {
          counts.push(stripByteCounts.value as number);
        }

        if (offsets.length > 0 && counts.length > 0) {
          const chunks: Buffer[] = [];
          for (let i = 0; i < offsets.length; i++) {
            const off = offsets[i];
            const len = counts[i] ?? counts[0];
            if (off > 0 && off + len <= buf.length) {
              chunks.push(buf.subarray(off, off + len));
            }
          }
          if (chunks.length > 0) {
            const result = Buffer.concat(chunks);
            if (result.length > 1000 &&
                result[0] === 0xFF && result[1] === 0xD8 && result[2] === 0xFF) {
              return result;
            }
          }
        }
      }
    }

    const nextOffsetPos = ifdOffset + 2 + entries.length * 12;
    if (nextOffsetPos + 4 <= buf.length) {
      ifdOffset = readUint32(buf, nextOffsetPos, littleEndian);
    } else {
      break;
    }
  }

  return null;
}

/** 从 TIFF 快速读取 Orientation 标签（0x0112） */
function readOrientationFromTiff(filePath: string): number {
  try {
    const buf = fs.readFileSync(filePath);
    if (buf.length < 8) return 1;
    const bom = buf.toString("ascii", 0, 2);
    const le = bom === "II";
    if (bom !== "II" && bom !== "MM") return 1;
    const magic = readUint16(buf, 2, le);
    if (magic !== 0x002A) return 1;
    let ifdOffset = readUint32(buf, 4, le);
    while (ifdOffset > 0 && ifdOffset < buf.length - 2) {
      const entries = parseIFD(buf, ifdOffset, le);
      const orient = findEntry(entries, 0x0112);
      if (orient && typeof orient.value === "number" && orient.value >= 1 && orient.value <= 8) {
        return orient.value;
      }
      const nextPos = ifdOffset + 2 + entries.length * 12;
      ifdOffset = nextPos + 4 <= buf.length ? readUint32(buf, nextPos, le) : 0;
    }
  } catch { /* ignore */ }
  return 1;
}

/** EXIF Orientation → 旋转角度 */
function orientationToDegrees(orientation: number): number {
  switch (orientation) {
    case 3: return 180;
    case 6: return 90;
    case 8: return 270;
    default: return 0;
  }
}

function extractJpegFromRaw(filePath: string): Buffer | null {
  const raw = fs.readFileSync(filePath);

  const tiffJpeg = extractJpegFromTiff(raw);
  if (tiffJpeg && tiffJpeg.length > 50000) {
    return tiffJpeg;
  }

  const soiMarker = Buffer.from([0xFF, 0xD8, 0xFF]);
  for (let i = raw.length - 2 * 1024 * 1024; i >= 0; i--) {
    if (i < 0) break;
    if (raw[i] === soiMarker[0] && raw[i + 1] === soiMarker[1] && raw[i + 2] === soiMarker[2]) {
      const jpegData = raw.subarray(i);
      if (jpegData.length > 50000) {
        return Buffer.from(jpegData);
      }
    }
  }

  if (tiffJpeg && tiffJpeg.length > 1000) {
    return tiffJpeg;
  }

  return null;
}

// ====== IPC Handlers ======

ipcMain.handle("select-folder", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle("scan-folder", async (_event, folderPath: string) => {
  try {
    const entries = fs.readdirSync(folderPath);
    const rawFiles = entries.filter((name) => {
      const ext = path.extname(name).toLowerCase();
      return RAW_EXTENSIONS.has(ext);
    });
    return rawFiles.map((name) => ({
      name,
      path: path.join(folderPath, name),
    }));
  } catch (err) {
    console.error("扫描文件夹失败:", err);
    return [];
  }
});

ipcMain.handle("get-thumbnail", async (_event, photoPath: string) => {
  try {
    const cacheKey = Buffer.from(photoPath).toString("base64")
      .replace(/[/+=]/g, "_");
    const cachePath = path.join(cacheDir, `${cacheKey}.jpg`);

    if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
      const cached = fs.readFileSync(cachePath);
      return `data:image/jpeg;base64,${cached.toString("base64")}`;
    }

    const jpegBuffer = extractJpegFromRaw(photoPath);
    if (!jpegBuffer) return null;

    // 读取方向并旋转缩略图
    const orient = readOrientationFromTiff(photoPath);
    const thumbBuffer = await sharp(jpegBuffer)
      .rotate(orientationToDegrees(orient))
      .resize(400, 267, { fit: "inside" })
      .jpeg({ quality: 80 })
      .toBuffer();

    fs.writeFile(cachePath, thumbBuffer, () => {});

    return `data:image/jpeg;base64,${thumbBuffer.toString("base64")}`;
  } catch (err) {
    console.error("生成缩略图失败:", photoPath, err);
    return null;
  }
});

ipcMain.handle("get-preview", async (_event, photoPath: string, rotationDeg: number = 0) => {
  try {
    const jpegBuffer = extractJpegFromRaw(photoPath);
    if (!jpegBuffer) return null;

    let processed = jpegBuffer;
    if (rotationDeg !== 0) {
      processed = await sharp(jpegBuffer)
        .rotate(rotationDeg)
        .jpeg({ quality: 92 })
        .toBuffer();
    }

    const base64 = processed.toString("base64");
    return `data:image/jpeg;base64,${base64}`;
  } catch (err) {
    console.error("生成预览失败:", photoPath, err);
    return null;
  }
});

ipcMain.handle("get-exif", async (_event, photoPath: string) => {
  try {
    const data = await exifr.parse(photoPath, {
      pick: [
        "ISO",
        "FNumber",
        "ExposureTime",
        "FocalLength",
        "DateTimeOriginal",
        "ImageWidth",
        "ImageHeight",
        "Make",
        "Model",
        "LensModel",
        "Orientation",
      ],
    });

    if (!data) return null;

    return {
      iso: data.ISO ?? null,
      aperture: data.FNumber ?? null,
      shutterSpeed: data.ExposureTime
        ? formatShutterSpeed(data.ExposureTime)
        : null,
      focalLength: data.FocalLength
        ? `${Math.round(data.FocalLength)}mm`
        : null,
      dateTaken: data.DateTimeOriginal
        ? formatDate(data.DateTimeOriginal)
        : null,
      width: data.ImageWidth ?? null,
      height: data.ImageHeight ?? null,
      camera: data.Make && data.Model
        ? `${data.Make} ${data.Model}`
        : null,
      lens: data.LensModel ?? null,
      orientation: (data.Orientation && data.Orientation >= 1 && data.Orientation <= 8) ? data.Orientation : readOrientationFromTiff(photoPath),
    };
  } catch (err) {
    console.error("读取 EXIF 失败:", photoPath, err);
    return null;
  }
});

// 专用：直接读取 EXIF Orientation（用 TIFF 解析器，最可靠）
ipcMain.handle("get-orientation", async (_event, photoPath: string) => {
  return readOrientationFromTiff(photoPath);
});

ipcMain.handle("toggle-pick", async (_event, filePath: string, active: boolean) => {
  try {
    const dir = path.dirname(filePath);
    const baseName = path.basename(filePath);

    if (active) {
      if (baseName.startsWith(PICK_PREFIX)) return filePath;
      let name = baseName;
      if (name.startsWith(REJECT_PREFIX)) name = name.slice(REJECT_PREFIX.length);
      const newName = PICK_PREFIX + name;
      const newPath = path.join(dir, newName);
      fs.renameSync(filePath, newPath);
      return newPath;
    } else {
      if (!baseName.startsWith(PICK_PREFIX)) return filePath;
      const newName = baseName.slice(PICK_PREFIX.length);
      const newPath = path.join(dir, newName);
      fs.renameSync(filePath, newPath);
      return newPath;
    }
  } catch (err) {
    console.error("切换精选标记失败:", err);
    return null;
  }
});

ipcMain.handle("toggle-reject", async (_event, filePath: string, active: boolean) => {
  try {
    const dir = path.dirname(filePath);
    const baseName = path.basename(filePath);

    if (active) {
      if (baseName.startsWith(REJECT_PREFIX)) return filePath;
      let name = baseName;
      if (name.startsWith(PICK_PREFIX)) name = name.slice(PICK_PREFIX.length);
      const newName = REJECT_PREFIX + name;
      const newPath = path.join(dir, newName);
      fs.renameSync(filePath, newPath);
      return newPath;
    } else {
      if (!baseName.startsWith(REJECT_PREFIX)) return filePath;
      const newName = baseName.slice(REJECT_PREFIX.length);
      const newPath = path.join(dir, newName);
      fs.renameSync(filePath, newPath);
      return newPath;
    }
  } catch (err) {
    console.error("切换删除标记失败:", err);
    return null;
  }
});

ipcMain.handle("confirm-delete", async (_event, filePaths: string[]) => {
  try {
    const result = await dialog.showMessageBox({
      type: "warning",
      title: "确认删除",
      message: `确定要将 ${filePaths.length} 张照片移至回收站吗？`,
      detail: "照片将被移至 Windows 回收站，你可以从回收站恢复。",
      buttons: ["取消", "确认删除"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });

    if (result.response === 1) {
      for (const filePath of filePaths) {
        await shell.trashItem(filePath);
      }
      return { success: true, count: filePaths.length };
    }

    return { success: false, count: 0 };
  } catch (err) {
    console.error("批量删除失败:", err);
    return { success: false, count: 0 };
  }
});

function formatShutterSpeed(value: number): string {
  if (value >= 1) {
    return `${value}s`;
  }
  const denominator = Math.round(1 / value);
  return `1/${denominator}s`;
}

function formatDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day} ${h}:${min}`;
}


