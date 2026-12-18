// JSZip returns untyped blobs. Older official and community packs can still
// contain them in IndexedDB. Only recover known raster signatures.
export async function typedRaster(blob: Blob): Promise<Blob> {
  if (blob.type && blob.type !== "application/octet-stream") return blob
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const header = String.fromCharCode(...bytes)
  let type = ""
  if (header.startsWith("RIFF") && header.slice(8) === "WEBP") type = "image/webp"
  else if (header.startsWith("\x89PNG\r\n\x1a\n")) type = "image/png"
  else if (header.startsWith("\xff\xd8\xff")) type = "image/jpeg"
  else if (/^GIF8[79]a/.test(header)) type = "image/gif"
  return type ? blob.slice(0, blob.size, type) : blob
}
