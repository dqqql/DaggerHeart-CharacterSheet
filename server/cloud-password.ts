import { scrypt, randomBytes, timingSafeEqual } from "node:crypto"

// OWASP's 32 MiB scrypt profile; use the native API supported at the Workers edge.
const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const prefix = "scrypt$32768$8$3$"
export const DUMMY_PASSWORD_HASH = prefix + "0".repeat(32) + "$" + "0".repeat(64)
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, parameters, (error, key) => error ? reject(error) : resolve(key))
  })
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex")
  return prefix + salt + "$" + (await derive(password, salt)).toString("hex")
}
export async function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith(prefix)) return false
  const [salt, hash, extra] = stored.slice(prefix.length).split("$")
  if (extra !== undefined || !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{64}$/.test(hash ?? "")) return false
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, "hex"))
}
