import { contextBridge, ipcRenderer } from "electron";

export interface PhotoEntry {
  name: string;
  path: string;
}

export interface ExifData {
  iso: number | null;
  aperture: number | null;
  shutterSpeed: string | null;
  focalLength: string | null;
  dateTaken: string | null;
  width: number | null;
  height: number | null;
  camera: string | null;
  lens: string | null;
  orientation: number;
}

contextBridge.exposeInMainWorld("electronAPI", {
  selectFolder: (): Promise<string | null> =>
    ipcRenderer.invoke("select-folder"),
  scanFolder: (folderPath: string): Promise<PhotoEntry[]> =>
    ipcRenderer.invoke("scan-folder", folderPath),
  getThumbnail: (photoPath: string): Promise<string | null> =>
    ipcRenderer.invoke("get-thumbnail", photoPath),
  getPreview: (photoPath: string, rotationDeg?: number): Promise<string | null> =>
    ipcRenderer.invoke("get-preview", photoPath, rotationDeg ?? 0),
  getExif: (photoPath: string): Promise<ExifData | null> =>
    ipcRenderer.invoke("get-exif", photoPath),
  togglePick: (filePath: string, active: boolean): Promise<string | null> =>
    ipcRenderer.invoke("toggle-pick", filePath, active),
  toggleReject: (filePath: string, active: boolean): Promise<string | null> =>
    ipcRenderer.invoke("toggle-reject", filePath, active),
  getOrientation: (photoPath: string): Promise<number> =>
    ipcRenderer.invoke("get-orientation", photoPath),
  confirmDelete: (filePaths: string[]): Promise<{ success: boolean; count: number }> =>
    ipcRenderer.invoke("confirm-delete", filePaths),
});


