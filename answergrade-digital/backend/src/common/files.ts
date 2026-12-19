import { BadRequestException, NotFoundException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { Upload } from './guards/auth.guard.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export type FileKind = 'pdf' | 'docx' | 'png' | 'jpg';

/** The real type of an uploaded file, from its first bytes. The browser's declared type is not trusted. */
export function kindOf(file: Upload | undefined, what: string, allowed: FileKind[]): FileKind {
  if (!file?.buffer?.length) throw new BadRequestException(`Choose a file for ${what}.`);
  if (file.buffer.length > MAX_FILE_BYTES) throw new BadRequestException(`${what}: the file must be 20 MB or smaller.`);
  const b = file.buffer;
  let kind: FileKind | null = null;
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') kind = 'pdf';
  else if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) kind = 'png';
  else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) kind = 'jpg';
  else if (b[0] === 0x50 && b[1] === 0x4b && /\.docx$/i.test(file.originalname ?? '')) kind = 'docx';
  if (!kind || !allowed.includes(kind))
    throw new BadRequestException(`${what}: upload ${allowed.map((k) => k.toUpperCase()).join(', ')}. The file's content does not match one of these.`);
  return kind;
}

/** Reads a page image written by the worker. `parts` are checked so a request can never leave `root`. */
export async function pageImage(root: string, ...parts: string[]): Promise<Buffer> {
  if (parts.some((p) => !/^[a-z0-9-]+(\.png)?$/i.test(p))) throw new NotFoundException();
  const path = resolve(root, ...parts);
  if (!path.startsWith(resolve(root) + sep)) throw new NotFoundException();
  try {
    return await readFile(path);
  } catch {
    throw new NotFoundException('This page image is not available.');
  }
}
