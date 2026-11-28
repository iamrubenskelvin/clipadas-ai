// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pendingUploadKey, R2_PART_BYTES, type MultipartCall, type MultipartAction, type PendingR2Upload } from "./r2-multipart";
import { uploadR2File } from "./r2-upload";
let receivedSizes: number[] = [];
let fail = false;
class FakeXHR {
  status = 200; timeout = 0; upload = { onprogress: (_event: { loaded: number }) => {} };
  onload = () => {}; onerror = () => {}; ontimeout = () => {}; onabort = () => {};
  open() {} getResponseHeader() { return '"etag"'; }
  send(blob: Blob) { receivedSizes.push(blob.size); queueMicrotask(() => { this.upload.onprogress({ loaded: blob.size }); if (fail) this.onerror(); else this.onload(); }); }
  abort() { this.onabort(); }
}
const base: PendingR2Upload = { owner: "owner", uploadId: "upload", key: "temp/owner/id/video.mp4", fileName: "video.mp4", fileSize: R2_PART_BYTES + 5, contentType: "video/mp4", completedParts: [{ PartNumber: 1, ETag: '"first"' }], complete: false };
beforeEach(() => { localStorage.clear(); receivedSizes = []; fail = false; vi.stubGlobal("XMLHttpRequest", FakeXHR); });
function service() {
  const actions: MultipartAction[] = [];
  const call: MultipartCall = async ({ data }) => {
    actions.push(data);
    if (data.action === "init_multipart") return { key: base.key, uploadId: base.uploadId };
    if (data.action === "resume_multipart") return { parts: base.completedParts, complete: false };
    if (data.action === "sign_part") return { url: "https://example.invalid/part" };
    return { complete: true };
  };
  return { call, actions };
}
describe("R2 upload recovery", () => {
  it("splits new uploads into 10 MiB chunks and checkpoints ETags", async () => {
    const { call, actions } = service();
    const file = new File([new Uint8Array(R2_PART_BYTES + 5)], "video.mp4", { type: "video/mp4" });
    const pending = await uploadR2File(file, { call, owner: "owner", signal: new AbortController().signal, onProgress: () => {} });
    expect(receivedSizes).toEqual([10485760, 5]);
    expect(pending.completedParts.map((part) => part.PartNumber)).toEqual([1, 2]);
    expect(JSON.parse(localStorage.getItem(pendingUploadKey("owner")) ?? "{}").complete).toBe(true);
    expect(actions.at(-1)?.action).toBe("complete_multipart");
  });
  it("reconciles server parts after F5 and skips the already uploaded chunk", async () => {
    localStorage.setItem(pendingUploadKey("owner"), JSON.stringify({ ...base, completedParts: [] }));
    const { call, actions } = service();
    await uploadR2File(new File([new Uint8Array(R2_PART_BYTES + 5)], "video.mp4"), { call, owner: "owner", signal: new AbortController().signal, onProgress: () => {} });
    expect(receivedSizes).toEqual([5]);
    expect(actions[0]?.action).toBe("resume_multipart");
    expect(actions.filter((action) => action.action === "init_multipart")).toHaveLength(0);
  });
  it("refuses a substituted file before signing or sending anything", async () => {
    localStorage.setItem(pendingUploadKey("owner"), JSON.stringify(base)); const { call, actions } = service();
    await expect(uploadR2File(new File(["x"], "other.mp4"), { call, owner: "owner", signal: new AbortController().signal, onProgress: () => {} })).rejects.toThrow(/mesmo arquivo/);
    expect(actions).toHaveLength(0); expect(receivedSizes).toHaveLength(0);
  });
  it("keeps the checkpoint after network failure and never completes missing parts", async () => {
    fail = true; vi.stubGlobal("setTimeout", (fn: () => void) => { queueMicrotask(fn); return 0; });
    const { call, actions } = service();
    await expect(uploadR2File(new File(["x"], "video.mp4"), { call, owner: "owner", signal: new AbortController().signal, onProgress: () => {} })).rejects.toThrow(/interrompida/);
    expect(localStorage.getItem(pendingUploadKey("owner"))).not.toBeNull();
    expect(actions.some((action) => action.action === "complete_multipart")).toBe(false);
    expect(receivedSizes).toHaveLength(3);
  });
  it("aborts the R2 session on explicit cancellation and removes its checkpoint", async () => {
    const controller = new AbortController(); const serviceMock = service();
    const call: MultipartCall = async (options) => { const result = await serviceMock.call(options); if (options.data.action === "init_multipart") controller.abort(); return result; };
    await expect(uploadR2File(new File(["x"], "video.mp4"), { call, owner: "owner", signal: controller.signal, onProgress: () => {} })).rejects.toThrow();
    expect(serviceMock.actions.at(-1)?.action).toBe("abort_multipart");
    expect(localStorage.getItem(pendingUploadKey("owner"))).toBeNull();
  });
  it("checkpoints before initialization and reuses its request ID if that response is lost", async () => {
    let requestId: string | undefined;
    const failure: MultipartCall=async({data})=>{
      if(data.action!=="init_multipart")throw new Error("Unexpected action");
      requestId=data.requestId;
      expect(JSON.parse(localStorage.getItem(pendingUploadKey("owner"))??"{}").uploadId).toBe("initializing");
      throw new TypeError("Lost initialization response");
    };
    const file=new File(["x"],"video.mp4",{type:"video/mp4"});
    await expect(uploadR2File(file,{call:failure,owner:"owner",signal:new AbortController().signal,onProgress:()=>{}})).rejects.toThrow(/Lost/);
    const restored=service();
    await uploadR2File(file,{call:restored.call,owner:"owner",signal:new AbortController().signal,onProgress:()=>{}});
    expect(restored.actions[0]).toMatchObject({action:"init_multipart",requestId});
  });
});
