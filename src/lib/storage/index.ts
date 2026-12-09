import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";

/**
 * 파일 접근 계층. 로컬 디스크 구현을 쓰지만, 이후 비공개 객체 저장소로
 * 옮길 수 있도록 화면·API 는 이 인터페이스만 사용한다.
 */
export interface FileStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): boolean;
  absolutePath(key: string): string;
  remove(key: string): Promise<void>;
  removeProject(projectId: string): Promise<void>;
}

export class LocalFileStorage implements FileStorage {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
    const full = path.resolve(this.root, normalized);
    const rootWithSep = path.resolve(this.root) + path.sep;
    if (!full.startsWith(rootWithSep)) {
      throw new Error("저장소 경로를 벗어난 접근입니다.");
    }
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  }

  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }

  exists(key: string): boolean {
    return fsSync.existsSync(this.resolve(key));
  }

  absolutePath(key: string): string {
    return this.resolve(key);
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  async removeProject(projectId: string): Promise<void> {
    const dir = this.resolve(path.join("projects", projectId));
    await fs.rm(dir, { recursive: true, force: true });
  }
}

declare global {
  var __ndpStorage: FileStorage | undefined;
}

export function getStorage(): FileStorage {
  if (!globalThis.__ndpStorage) {
    globalThis.__ndpStorage = new LocalFileStorage(config.storageDir);
  }
  return globalThis.__ndpStorage;
}

export const storageKeys = {
  original: (projectId: string, photoId: string, ext: string) =>
    `projects/${projectId}/originals/${photoId}.${ext}`,
  derivative: (projectId: string, derivativeId: string) =>
    `projects/${projectId}/derived/${derivativeId}.png`,
  output: (projectId: string, outputId: string, filename: string) =>
    `projects/${projectId}/outputs/${outputId}-${filename}`,
  brandLogo: (ownerKey: string, kitId: string, ext: string) =>
    `brand/${ownerKey}/${kitId}.${ext}`,
  banner: (ownerKey: string, bannerId: string, ext: string) =>
    `banners/${ownerKey}/${bannerId}.${ext}`,
};
