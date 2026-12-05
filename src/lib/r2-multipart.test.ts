import { describe, expect, it } from "vitest";
import { assertOwnerKey, assertSameUpload, multipartSchema, pendingSchema, R2_PART_BYTES, R2_PART_URL_SECONDS, R2_READ_URL_SECONDS, r2FitsQuota, validateUploadedParts } from "./r2-multipart";
const pending = { owner: "owner", key: "temp/owner/id/video.mp4", uploadId: "upload", fileName: "video.mp4", fileSize: 20, contentType: "video/mp4", completedParts: [], complete: false };
describe("Phase 2 storage rules", () => {
  it("accepts a YouTube source requestId without projectId or clipId", () => {
    const operation = { action: "init_multipart", fileName: "youtube-source.mp4", fileSize: 10485763, contentType: "video/mp4", requestId: "00000000-0000-4000-8000-000000000001" };
    expect(multipartSchema.parse(operation)).toEqual(operation);
  });
  it("permits exactly 9126805504 bytes including the new file", () => {
    expect(r2FitsQuota(9126805503, 1)).toBe(true);
    expect(r2FitsQuota(9126805503, 2)).toBe(false);
  });
  it("includes other in-flight reservations in the same safe limit", () => {
    expect(r2FitsQuota(9126805500, 3, 1)).toBe(true);
    expect(r2FitsQuota(9126805500, 3, 2)).toBe(false);
  });
  it("uses 10 MiB parts and permits only the last part below 5 MiB", () => {
    expect(R2_PART_BYTES).toBe(10485760);
    expect(validateUploadedParts([{ PartNumber: 1, ETag: '"a"', Size: 10485760 }, { PartNumber: 2, ETag: '"b"', Size: 3 }], 10485763)).toHaveLength(2);
    expect(() => validateUploadedParts([{ PartNumber: 1, ETag: '"a"', Size: 3 }, { PartNumber: 2, ETag: '"b"', Size: 10485760 }], 10485763)).toThrow();
  });
  it("signs parts for one hour and private reads for two hours", () => {
    expect(R2_PART_URL_SECONDS).toBe(3600); expect(R2_READ_URL_SECONDS).toBe(7200);
  });
  it("requires the same filename and byte count for resume", () => {
    expect(() => assertSameUpload({ name: "video.mp4", size: 20 }, pending)).not.toThrow();
    expect(() => assertSameUpload({ name: "other.mp4", size: 20 }, pending)).toThrow();
    expect(() => assertSameUpload({ name: "video.mp4", size: 21 }, pending)).toThrow();
  });
  it("never grants access to another owner's namespace or traversal paths", () => {
    expect(() => assertOwnerKey("temp/owner/id/video.mp4", "owner")).not.toThrow();
    for (const path of ["temp/other/id/video.mp4", "clips/other/id/video.mp4", "temp/owner/../video.mp4", "temp/owner/id\\evil/video.mp4"]) expect(() => assertOwnerKey(path, "owner")).toThrow();
  });
  it("rejects an incomplete, out-of-order or oversized part list", () => {
    expect(() => validateUploadedParts([], 1)).toThrow();
    expect(() => validateUploadedParts([{ PartNumber: 2, ETag: "a", Size: 1 }], 1)).toThrow();
    expect(() => validateUploadedParts([{ PartNumber: 1, ETag: "a", Size: 2 }], 1)).toThrow();
  });
  it("persists only resume metadata, never R2 credentials", () => {
    const parsed = pendingSchema.parse({ ...pending, encrypted_secret_key: "not-permitted", secret_access_key: "not-permitted" });
    expect(parsed).toEqual(pending);
  });
  it("does not accept unsafe file sizes or part numbers", () => {
    expect(multipartSchema.safeParse({ action: "init_multipart", fileName: "video.mp4", fileSize: 9126805505, contentType: "video/mp4" }).success).toBe(false);
    expect(multipartSchema.safeParse({ action: "sign_part", key: pending.key, uploadId: "upload", partNumber: 0 }).success).toBe(false);
  });
});
