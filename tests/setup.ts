import "@testing-library/jest-dom/vitest"

// Mock console methods for cleaner test output if needed
// You can uncomment these if you want to silence console logs during tests
// import { vi } from 'vitest'
// vi.spyOn(console, 'log').mockImplementation(() => {})
// vi.spyOn(console, 'warn').mockImplementation(() => {})
// vi.spyOn(console, 'error').mockImplementation(() => {})

// happy-dom lacks browser image decoding. Read actual WebP dimensions for
// the same manifest checks used by the market and the bundled archive.
if (typeof window !== "undefined" && !globalThis.createImageBitmap) {
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true, writable: true,
    async value(blob: Blob) {
      const sharp = (await import("sharp")).default
      const { width, height } = await sharp(Buffer.from(await blob.arrayBuffer())).metadata()
      return { width, height, close() {} }
    },
  })
}
