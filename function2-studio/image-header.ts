type InputFormat = "png" | "jpeg" | "svg" | "pdf" | "gif" | "webp" | "unknown";

/** Identify the format from the bytes themselves (the declared type and filename are not trusted). */
export function sniffFormat(bytes: Uint8Array): InputFormat {
  const b = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, n: number) => String.fromCharCode(...bytes.subarray(from, from + n));
  if (b(0) === 0x89 && ascii(1, 3) === "PNG" && b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a) return "png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "jpeg";
  if (ascii(0, 5) === "%PDF-") return "pdf";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "webp";
  const head = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^﻿/, "");
  if (/^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(head)) return "svg";
  return "unknown";
}

const u16 = (d: Uint8Array, o: number, le: boolean) => (le ? d[o]! | (d[o + 1]! << 8) : (d[o]! << 8) | d[o + 1]!);
const u32 = (d: Uint8Array, o: number, le: boolean) => (le ? (d[o]! | (d[o + 1]! << 8) | (d[o + 2]! << 16)) + d[o + 3]! * 0x1000000 : d[o]! * 0x1000000 + ((d[o + 1]! << 16) | (d[o + 2]! << 8) | d[o + 3]!));

/** EXIF/TIFF orientation tag (0x0112) of IFD0, or null when absent. Throws on a structure it cannot read. */
export function tiffOrientation(t: Uint8Array): number | null {
  const order = String.fromCharCode(t[0] ?? 0, t[1] ?? 0);
  if (order !== "II" && order !== "MM") throw new Error("EXIF block has no byte-order mark");
  const le = order === "II";
  if (u16(t, 2, le) !== 42) throw new Error("EXIF block is not TIFF");
  const ifd = u32(t, 4, le);
  if (ifd + 2 > t.length) throw new Error("EXIF IFD0 out of range");
  const n = u16(t, ifd, le);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) throw new Error("EXIF entry out of range");
    if (u16(t, e, le) === 0x0112) return u16(t, e + 8, le);
  }
  return null;
}

/** Size and orientation from a PNG header (IHDR, plus an eXIf chunk before the image data). */
export function pngInfo(d: Uint8Array): { widthPx: number; heightPx: number; orientation: number | null } {
  if (sniffFormat(d) !== "png" || d.length < 33 || String.fromCharCode(...d.subarray(12, 16)) !== "IHDR") throw new Error("not a PNG with an IHDR header");
  const widthPx = u32(d, 16, false), heightPx = u32(d, 20, false);
  let orientation: number | null = null;
  for (let o = 8; o + 8 <= d.length; ) {
    const len = u32(d, o, false);
    const type = String.fromCharCode(...d.subarray(o + 4, o + 8));
    if (type === "IDAT" || type === "IEND") break;
    if (type === "eXIf") orientation = tiffOrientation(d.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  return { widthPx, heightPx, orientation };
}

/** Size (SOF marker) and EXIF orientation (APP1) from a JPEG header. */
export function jpegInfo(d: Uint8Array): { widthPx: number; heightPx: number; orientation: number | null } {
  if (sniffFormat(d) !== "jpeg") throw new Error("not a JPEG");
  let orientation: number | null = null;
  for (let o = 2; o + 4 <= d.length; ) {
    if (d[o] !== 0xff) throw new Error(`JPEG marker expected at byte ${o}`);
    const m = d[o + 1]!;
    if (m === 0xff) { o++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { o += 2; continue; }
    const len = u16(d, o + 2, false);
    if (m === 0xe1 && String.fromCharCode(...d.subarray(o + 4, o + 10)) === "Exif\0\0") orientation = tiffOrientation(d.subarray(o + 10, o + 2 + len));
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { heightPx: u16(d, o + 5, false), widthPx: u16(d, o + 7, false), orientation };
    }
    if (m === 0xda) break;
    o += 2 + len;
  }
  throw new Error("JPEG has no frame header (SOF)");
}
