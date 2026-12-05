import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
const fixture = vi.hoisted(() => ({
  commands: [] as { name: string; input: Record<string, unknown> }[],
  filters: [] as [string,string,unknown][],
  item: {} as Record<string, unknown>, project: null as Record<string,unknown> | null,
  quotaBlocked: false, incomplete: false, noSuchUpload: false, deletionBlocked: false, materializeReservation: false,
  rpc: vi.fn(), signed: vi.fn(),
}));
vi.mock("./r2-crypto.server", () => ({ decryptR2Secret: async () => "server-secret" }));
vi.mock("./r2.server", () => ({ readR2Usage: async () => 0, r2Client: () => ({
  destroy: vi.fn(), send: async (command: { constructor: { name: string }; input: Record<string,unknown> }) => {
    fixture.commands.push({ name: command.constructor.name, input: command.input });
    if (command.constructor.name === "ListPartsCommand") {
      if (fixture.noSuchUpload) { const error = new Error("gone"); error.name = "NoSuchUpload"; throw error; }
      return { Parts: fixture.incomplete ? [] : [{ PartNumber: 1, ETag: '"etag"', Size: 5 }], IsTruncated: false };
    }
    if (command.constructor.name === "HeadObjectCommand") return { ContentLength: 5 };
    if (command.constructor.name === "UploadPartCopyCommand") return { CopyPartResult: { ETag: '"copied"' } };
    return { UploadId: "upload" };
  },
}) }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: (...args: unknown[]) => { fixture.signed(...args); return "https://example.invalid/signed"; } }));
import { handleR2Multipart } from "./r2-multipart.server";
const owner = "461e1d29-ffa1-4105-99f3-d75674f4bacc", key = `temp/${owner}/session/video.mp4`;
function client() {
  return {
    rpc: async (name: string, args: Record<string, unknown>) => {
      fixture.rpc(name,args);
      if (fixture.materializeReservation && name === "reserve_r2_upload" && !fixture.quotaBlocked) fixture.item = { id: "reservation", object_key: args["p_key"], file_name: args["p_name"], file_size: args["p_size"], status: "reserved", upload_id: null };
      return fixture.deletionBlocked && name === "claim_original_deletion" ? { error: { message: "Processamento pendente" }, data: null } : fixture.quotaBlocked && name === "reserve_r2_upload" ? { error: { message: "Espaço insuficiente" }, data: null } : { error: null, data: "reservation" };
    },
    from: (table: string) => {
      let keyFilter: unknown;
      let update: Record<string, unknown> | undefined;
      const chain = {
        select: () => chain, update: (value: Record<string, unknown>) => { update = value; return chain; }, insert: () => chain,
        eq: (field: string,value: unknown) => { fixture.filters.push([table,field,value]); if(field==="object_key")keyFilter=value; return chain; },
        maybeSingle: async () => {
          if (fixture.materializeReservation && table === "r2_uploads" && update && keyFilter === fixture.item["object_key"]) Object.assign(fixture.item, update);
          return { error: null, data: table === "user_r2_configs" ? { id: "cfg", account_id: "a".repeat(32), bucket_name: "bucket", access_key_id: "access", encrypted_secret_key: "ciphertext", is_connected: true,updated_at:"2026-11-28T00:00:00Z" } : table === "r2_uploads" ? (!keyFilter || keyFilter===fixture.item["object_key"] ? fixture.item : null) : fixture.project };
        },
        then: (resolve: (value: { error: null; data: unknown[] }) => unknown) => Promise.resolve({ error: null, data: fixture.project ? [fixture.project] : [] }).then(resolve),
      };
      return chain;
    },
  } as unknown as SupabaseClient<Database>;
}
beforeEach(() => {
  vi.clearAllMocks(); fixture.commands=[]; fixture.filters=[]; fixture.project=null; fixture.quotaBlocked=false; fixture.incomplete=false; fixture.noSuchUpload=false; fixture.deletionBlocked=false; fixture.materializeReservation=false;
  fixture.item={ id: "record", object_key: key, upload_id: "upload", status: "uploading", file_size: 5, file_name: "video.mp4", content_type: "video/mp4", purpose: "source", config_id: "cfg", project_id: null, clip_id: null };
});
const run = (data: Parameters<typeof handleR2Multipart>[0]) => handleR2Multipart(data,owner,client(),client(),"encryption");
describe("authenticated multipart boundary", () => {
  it("initializes the YouTube source with job requestId and no projectId, then reuses it", async () => {
    const requestId = "00000000-0000-4000-8000-000000000001";
    const sourceKey = `temp/${owner}/${requestId}/youtube-source.mp4`;
    fixture.materializeReservation = true;
    const operation = { action: "init_multipart" as const, requestId, fileName: "youtube-source.mp4", fileSize: 10485763, contentType: "video/mp4" };
    await expect(run(operation)).resolves.toEqual({ key: sourceKey, uploadId: "upload" });
    expect(fixture.rpc).toHaveBeenCalledWith("reserve_r2_upload", { p_owner: owner, p_key: sourceKey, p_name: "youtube-source.mp4", p_size: 10485763, p_type: "video/mp4", p_purpose: "source" });
    expect(fixture.commands.map(command => command.name)).toEqual(["CreateMultipartUploadCommand"]);
    await expect(run(operation)).resolves.toMatchObject({ key: sourceKey, uploadId: "upload" });
    expect(fixture.rpc.mock.calls.filter(call => call[0] === "reserve_r2_upload")).toHaveLength(1);
    expect(fixture.commands).toHaveLength(1);
  });
  it("preserves the reservation error as the cause for server diagnostics", async () => {
    fixture.quotaBlocked = true;
    await expect(run({ action: "init_multipart", requestId: "00000000-0000-4000-8000-000000000001", fileName: "youtube-source.mp4", fileSize: 5, contentType: "video/mp4" })).rejects.toMatchObject({ cause: { message: "Espaço insuficiente" } });
  });
  it("denies another owner before reading credentials or issuing S3 commands", async () => {
    await expect(run({ action: "get_signed_url", key: "temp/another-owner/session/video.mp4" })).rejects.toThrow(/pertence/);
    expect(fixture.commands).toHaveLength(0); expect(fixture.filters).toHaveLength(0);
  });
  it("binds both object lookup and upload ID to the authenticated owner and configuration", async () => {
    await expect(run({ action: "sign_part", key, uploadId: "substituted", partNumber: 1 })).rejects.toThrow(/Identificador/);
    expect(fixture.filters).toContainEqual(["r2_uploads","user_id",owner]);
    expect(fixture.filters).toContainEqual(["r2_uploads","config_id","cfg"]);
    expect(fixture.signed).not.toHaveBeenCalled();
  });
  it("reserves quota before creating a multipart upload and blocks insufficient capacity", async () => {
    fixture.quotaBlocked=true;
    await expect(run({ action: "init_multipart", fileName: "video.mp4", fileSize: 5, contentType: "video/mp4" })).rejects.toThrow(/Espaço insuficiente/);
    expect(fixture.rpc).toHaveBeenCalledWith("reserve_r2_upload",expect.objectContaining({ p_owner: owner, p_size: 5 }));
    expect(fixture.commands).toHaveLength(0);
  });
  it("signs the fixed expected part size for one hour without returning credentials", async () => {
    const result=await run({ action: "sign_part", key, uploadId: "upload", partNumber: 1 });
    expect(result).toEqual({ url: "https://example.invalid/signed" });
    expect(fixture.signed.mock.calls[0]?.[1]).toMatchObject({ input: { ContentLength: 5, PartNumber: 1 } });
    expect(fixture.signed.mock.calls[0]?.[2]).toMatchObject({ expiresIn: 3600 });
  });
  it("does not complete a client-claimed part absent from R2", async () => {
    fixture.incomplete=true;
    await expect(run({ action: "complete_multipart", key, uploadId: "upload", parts: [{ PartNumber: 1, ETag: '"etag"' }] })).rejects.toThrow(/incompleto/);
    expect(fixture.commands.some((c)=>c.name==="CompleteMultipartUploadCommand")).toBe(false);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it("recovers a successful completion whose response was lost before F5", async () => {
    fixture.noSuchUpload=true;
    await expect(run({ action: "resume_multipart", key, uploadId: "upload" })).resolves.toMatchObject({ complete: true });
    expect(fixture.rpc).toHaveBeenCalledWith("finish_r2_upload",{ p_owner: owner,p_key:key,p_status:"complete" });
    expect(fixture.commands.some((c)=>c.name==="CompleteMultipartUploadCommand")).toBe(false);
  });
  it("waits for every saved final clip before deleting any temporary source", async () => {
    fixture.project={ id:"project",video_storage:"r2",video_path:key,clips:[{id:"a"},{id:"b"}],r2_exports:{a:`clips/${owner}/project/a.webm`} };
    await expect(run({ action: "cleanup_project", projectId: "project" })).resolves.toEqual({ cleaned: false });
    expect(fixture.commands).toHaveLength(0);
  });
  it("does not delete the source currently used by the editor", async () => {
    fixture.item["status"]="complete"; fixture.project={id:"project",video_path:key,r2_exports:{}};
    await expect(run({action:"delete_object",key})).rejects.toThrow(/necessário/);
    expect(fixture.commands).toHaveLength(0);
  });
  it("requires explicit confirmation to delete a project original", async () => {
    fixture.item["status"]="complete"; fixture.item["project_id"]="project";
    fixture.project={id:"project",video_path:key,r2_exports:{}};
    await expect(run({action:"delete_object",key,originalProjectId:"project"})).rejects.toThrow(/Confirme/);
    expect(fixture.commands).toHaveLength(0);
  });
  it("deletes only the confirmed raw original and preserves exported cut keys", async () => {
    const cutKey=`clips/${owner}/project/cut.mp4`;
    fixture.item["status"]="complete"; fixture.item["project_id"]="project";
    fixture.project={id:"project",video_path:key,r2_exports:{a:cutKey}};
    await run({action:"delete_object",key,originalProjectId:"project",confirmed:true});
    const removed=fixture.commands.filter(c=>c.name==="DeleteObjectCommand");
    expect(removed.map(c=>c.input["Key"])).toEqual([key]);
    expect(fixture.rpc).toHaveBeenCalledWith("finish_r2_upload",{p_owner:owner,p_key:key,p_status:"deleted"});
  });
  it("never uses original deletion to remove a finalized clip", async () => {
    fixture.item["purpose"]="clip";fixture.item["project_id"]="project";
    await expect(run({action:"delete_object",key,originalProjectId:"project",confirmed:true})).rejects.toThrow(/original/);
    expect(fixture.commands).toHaveLength(0);
  });
  it("does not delete an original needed by a running or queued job", async () => {
    fixture.deletionBlocked=true; fixture.item["purpose"]="source"; fixture.item["project_id"]="project";
    fixture.project={id:"project",video_path:key,r2_exports:{}};
    await expect(run({action:"delete_object",key,originalProjectId:"project",confirmed:true})).rejects.toThrow(/processamento/);
    expect(fixture.commands).toHaveLength(0);
  });
  it("signs completed private media for two hours", async () => {
    fixture.item["status"]="complete";
    await run({action:"get_signed_url",key});
    expect(fixture.signed.mock.calls[0]?.[2]).toMatchObject({ expiresIn:7200 });
  });
  it("reuses the same initialized upload after F5 without a second reservation", async () => {
    const requestId="00000000-0000-4000-8000-000000000001";
    fixture.item["object_key"]=`temp/${owner}/${requestId}/video.mp4`;
    await expect(run({action:"init_multipart",requestId,fileName:"video.mp4",fileSize:5,contentType:"video/mp4"})).resolves.toMatchObject({uploadId:"upload"});
    expect(fixture.commands).toHaveLength(0); expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it("archives the original timeline before deleting temp and accounts for both operations", async () => {
    fixture.item["status"]="complete"; fixture.item["project_id"]="project"; fixture.item["cleanup_key"]=null;
    fixture.project={id:"project",video_storage:"r2",video_path:key,clips:[{id:"a"}],r2_exports:{a:`clips/${owner}/project/a.mp4`}};
    const result=await run({action:"cleanup_project",projectId:"project"});
    expect(result).toEqual({cleaned:true,key:`clips/${owner}/project/source/video.mp4`});
    const names=fixture.commands.map(c=>c.name);
    expect(names.indexOf("UploadPartCopyCommand")).toBeLessThan(names.indexOf("DeleteObjectCommand"));
    expect(fixture.rpc).toHaveBeenCalledWith("move_r2_source",expect.objectContaining({p_old_key:key,p_owner:owner}));
    expect(fixture.rpc).toHaveBeenCalledWith("finish_r2_upload",{p_owner:owner,p_key:key,p_status:"deleted"});
  });
  it("never exceeds the safe limit while making the re-editing copy", async () => {
    fixture.quotaBlocked=true; fixture.item["status"]="complete";fixture.item["project_id"]="project";
    fixture.project={id:"project",video_storage:"r2",video_path:key,clips:[{id:"a"}],r2_exports:{a:`clips/${owner}/project/a.mp4`}};
    await expect(run({action:"cleanup_project",projectId:"project"})).resolves.toEqual({cleaned:false,cleanupPending:true});
    expect(fixture.commands.some(c=>c.name==="DeleteObjectCommand"||c.name==="UploadPartCopyCommand")).toBe(false);
  });
});
