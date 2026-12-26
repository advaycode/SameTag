import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";

import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";

import { openCloset } from "@/lib/server/closet/closet";
import { FolderCloset, FolderPictures, MemoryPictures, shaOf } from "@/lib/server/closet/disk";
import { hasAiLabel } from "@/lib/server/closet/label";
import { keepPicture, sniffPicture } from "@/lib/server/closet/pictures";
import { emptyCloset } from "@/lib/server/closet/store";

import { cm, fixture, labelled, testConfig } from "../helpers/harness";

const made: string[] = [];
function folder(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sametag-closet-"));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the closet on disk", () => {
  it("writes the whole file at once and reads it back", () => {
    const dir = folder();
    const disk = new FolderCloset(dir, () => undefined);
    expect(disk.load()).toBeNull();
    const state = { ...emptyCloset(), takes: [21_000, 19_200] };
    disk.save(state);
    expect(disk.load()).toEqual(state);
    expect(readdirSync(dir)).toEqual(["closet.json"]);
  });

  it("never writes over a file it cannot read", () => {
    const dir = folder();
    const logs: Array<[string, unknown]> = [];
    writeFileSync(path.join(dir, "closet.json"), '{"version":3,"pieces":[{"title":"somebody\'s coat"');
    const disk = new FolderCloset(dir, (event, data) => logs.push([event, data]));
    expect(disk.load()).toBeNull();
    disk.save(emptyCloset());
    const kept = readdirSync(dir).find((name) => name.includes("unreadable"))!;
    expect(readFileSync(path.join(dir, kept), "utf8")).toContain("somebody's coat");
    expect(logs).toEqual([["closet-file-unreadable", { kept, reason: "not-json" }]]);
  });

  it.each([
    ["broken in the middle", '{"version":3,"pieces":[{"title":Rosa}]}', "not-json"],
    ["of another version", '{"version":2,"pieces":[{"title":"Rosa"}]}', "other-version"],
  ])("logs why it was put aside and none of what is in it: %s", (_name, text, reason) => {
    const dir = folder();
    const logs: unknown[] = [];
    writeFileSync(path.join(dir, "closet.json"), text);
    expect(new FolderCloset(dir, (_event, data) => logs.push(data)).load()).toBeNull();
    expect(logs).toMatchObject([{ reason }]);
    expect(JSON.stringify(logs)).not.toContain("Rosa");
  });
});

describe("opening a closet", () => {
  const open = (dir: string) => openCloset({ config: testConfig({ dataDir: dir }), provider: null, now: Date.now, log: () => undefined, deskTimers: false });
  const kept = (dir: string) => readdirSync(path.join(dir, "pictures"));

  it("finds everything where it was, and clears up a picture nothing refers to", async () => {
    const dir = folder();
    const first = open(dir);
    const photo = (await keepPicture(first.pictures, fixture("coat.jpg")))!;
    first.store.hang({ title: "Blue coat", color: "#334455", lengths: cm(84, 56), photo, cut: null, no: "27", asks: true });
    // As after a crash: the volunteer is gone from the closet, the file is still there.
    first.pictures.put(fixture("figure.jpg"), "image/jpeg");
    writeFileSync(path.join(dir, "pictures", "notes.txt"), "not ours to delete");

    const second = open(dir);
    expect(second.store.pieces("adult")).toMatchObject([{ title: "Blue coat", no: "27" }]);
    expect(second.pictures.get(photo.sha)).not.toBeNull();
    expect(kept(dir).sort()).toEqual([`${photo.sha}.jpg`, "notes.txt"].sort());
  });

  it("keeps every picture when the closet's own file cannot be read", async () => {
    const dir = folder();
    const first = open(dir);
    const photo = (await keepPicture(first.pictures, fixture("coat.jpg")))!;
    first.store.hang({ title: "Blue coat", color: "#334455", lengths: cm(84, 56), photo, cut: null, no: "27", asks: true });
    writeFileSync(path.join(dir, "closet.json"), "{half a file");
    expect(open(dir).store.pieces()).toEqual([]);
    expect(kept(dir)).toEqual([`${photo.sha}.jpg`]);
    // The next start finds no file at all, and still leaves them alone.
    const second = open(dir);
    expect(second.store.pieces()).toEqual([]);
    expect(kept(dir)).toEqual([`${photo.sha}.jpg`]);
    // Neither does the start after somebody went on working, as long as the old file waits to be repaired.
    second.store.askForSize({ size: "10", sleeveReach: 600_000, flatWidth: 400_000, show: true, up: true });
    expect(open(dir).store.hangers()).toHaveLength(1);
    expect(kept(dir)).toEqual([`${photo.sha}.jpg`]);
    rmSync(path.join(dir, readdirSync(dir).find((name) => name.includes("unreadable"))!));
    open(dir);
    expect(kept(dir)).toEqual([]);
  });
});

describe("pictures on disk", () => {
  it("are named by their exact bytes and come back unchanged", () => {
    const dir = folder();
    const pictures = new FolderPictures(dir);
    const bytes = labelled("one");
    const sha = pictures.put(bytes, "image/jpeg");
    expect(sha).toBe(shaOf(bytes));
    expect(Buffer.from(pictures.get(sha)!.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(pictures.put(bytes, "image/jpeg")).toBe(sha);
    expect(readdirSync(path.join(dir, "pictures"))).toHaveLength(1);
  });

  it("are gone from the disk when they are removed, and nothing outside the folder can be named", () => {
    const dir = folder();
    const pictures = new FolderPictures(dir);
    const [one, two] = [pictures.put(labelled("one"), "image/jpeg"), pictures.put(labelled("two"), "image/jpeg")];
    pictures.remove([one, "../closet"]);
    expect(pictures.get(one)).toBeNull();
    expect(pictures.get("../closet")).toBeNull();
    expect(pictures.get(two)).not.toBeNull();
    pictures.tidy(new Set());
    expect(readdirSync(path.join(dir, "pictures"))).toEqual([]);
  });

  it("stay inside a ceiling in memory, oldest out first", () => {
    const pictures = new MemoryPictures(250);
    const shas = [1, 2, 3].map((n) => pictures.put(new Uint8Array(100).fill(n), "image/jpeg"));
    expect(pictures.size).toBe(2);
    expect(pictures.get(shas[0]!)).toBeNull();
    expect(pictures.get(shas[2]!)).not.toBeNull();
  });
});

describe("what a picture is", () => {
  it("is read from its bytes, and a changed file is not a picture", async () => {
    expect(sniffPicture(fixture("figure.jpg"))).toBe("image/jpeg");
    expect(sniffPicture(fixture("tiny.png"))).toBe("image/png");
    expect(sniffPicture(fixture("not-an-image.jpg"))).toBeNull();
    const pictures = new MemoryPictures();
    expect(await keepPicture(pictures, fixture("not-an-image.jpg"))).toBeNull();
    expect(await keepPicture(pictures, fixture("broken.jpg"))).toBeNull();
    expect(pictures.size).toBe(0);
    expect(await keepPicture(pictures, fixture("figure.jpg"))).toMatchObject({ type: "image/jpeg", width: 900, height: 1200, wall: ["#dcd6c8", "#dcd6c8"] });
  });
});

describe("Clothsy's AI label", () => {
  /** The smallest PNG with one text chunk in it. The checksum is not looked at. */
  function png(text: string, compressed: boolean): Uint8Array {
    const body = Buffer.concat([Buffer.from("XML:com.adobe.xmp\0", "latin1"), Buffer.from([compressed ? 1 : 0, 0, 0, 0]), compressed ? deflateSync(Buffer.from(text)) : Buffer.from(text)]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), size, Buffer.from("iTXt"), body, Buffer.alloc(4)]));
  }
  const xmp = '<rdf:Description Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia"/>';

  it("is found where the docs say it is, in all three formats", () => {
    expect(hasAiLabel(labelled("one"))).toBe(true);
    expect(hasAiLabel(png(xmp, false))).toBe(true);
    expect(hasAiLabel(png(xmp, true))).toBe(true);
    expect(hasAiLabel(new Uint8Array(Buffer.from(`RIFF\0\0\0\0WEBPXMP ${xmp}`, "latin1")))).toBe(true);
  });

  it("is found in a file that sharp wrote, whichever way it packs the text", async () => {
    const packet = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta>`;
    const plain = () => sharp({ create: { width: 40, height: 40, channels: 3, background: "#8899aa" } });
    for (const format of ["png", "jpeg", "webp"] as const) {
      expect(hasAiLabel(new Uint8Array(await plain().withXmp(packet).toFormat(format).toBuffer())), format).toBe(true);
      expect(hasAiLabel(new Uint8Array(await plain().toFormat(format).toBuffer())), format).toBe(false);
    }
  });

  it("is missing when it is missing", () => {
    expect(hasAiLabel(fixture("figure.jpg"))).toBe(false);
    expect(hasAiLabel(labelled("one", "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture"))).toBe(false);
    expect(hasAiLabel(png("nothing", true))).toBe(false);
    expect(hasAiLabel(new Uint8Array())).toBe(false);
  });
});
