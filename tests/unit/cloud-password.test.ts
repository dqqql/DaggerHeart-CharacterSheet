import { describe, expect, it } from "vitest"
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "@/server/cloud-password"

describe("cloud account passwords", () => {
  it("uses a fresh salt and verifies Unicode passwords without storing plaintext", async () => {
    const password = "测试 Password🙂1234"
    const first = await hashPassword(password)
    const second = await hashPassword(password)
    expect(first).not.toBe(second)
    expect(first).not.toContain(password)
    expect(await verifyPassword(password, first)).toBe(true)
    expect(await verifyPassword(password + "wrong", first)).toBe(false)
    expect(await verifyPassword(password, DUMMY_PASSWORD_HASH)).toBe(false)
  })
  it("rejects malformed or unbounded work factors without attempting them", async () => {
    expect(await verifyPassword("anything", "scrypt$999999999999$8$3$salt$hash")).toBe(false)
    expect(await verifyPassword("anything", "scrypt$32768$8$3$invalid$invalid")).toBe(false)
  })
})
