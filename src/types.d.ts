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

export interface DeleteResult {
  success: boolean;
  count: number;
}

export interface ElectronAPI {
  selectFolder: () => Promise<string | null>;
  scanFolder: (folderPath: string) => Promise<PhotoEntry[]>;
  getThumbnail: (photoPath: string) => Promise<string | null>;
  getPreview: (photoPath: string, rotationDeg?: number) => Promise<string | null>;
  getExif: (photoPath: string) => Promise<ExifData | null>;
  togglePick: (filePath: string, active: boolean) => Promise<string | null>;
  toggleReject: (filePath: string, active: boolean) => Promise<string | null>;
  getOrientation: (photoPath: string) => Promise<number>;
  confirmDelete: (filePaths: string[]) => Promise<DeleteResult>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}


