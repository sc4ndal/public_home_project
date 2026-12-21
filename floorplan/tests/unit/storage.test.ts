import { describe, expect, it } from "vitest";
import { parseExportFile, toExportFile } from "../../src/lib/storage";
import { DEFAULT_DETECT, type Project } from "../../src/lib/types";

const W = 40;
const H = 30;

function project(over: Partial<Project> = {}): Project {
  return {
    id: "p",
    name: "다다미 집",
    createdAt: 0,
    updatedAt: 0,
    image: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
    width: W,
    height: H,
    calibration: null,
    detect: DEFAULT_DETECT,
    mask: { width: W, height: H, data: new Uint8Array(W * H) },
    wallHeight: 230,
    windowSill: 90,
    furniture: [
      { id: "t", type: "bathtub", name: "욕조", x: 10, y: 10, rotation: 90, w: 150, d: 75, h: 55, color: "#f7f6f2", mount: "wall", auto: true },
    ],
    doors: [],
    tatami: [
      { x: 2, y: 2, w: 18, h: 9 },
      { x: 20, y: 2, w: 9, h: 18 },
    ],
    areaMarks: [{ x: 5, y: 6, outside: true }],
    thumbnail: "",
    ...over,
  };
}

describe("내보내기/가져오기: 다다미와 자동 욕조", () => {
  it("다다미와 자동 욕조 표시를 그대로 옮긴다", async () => {
    const file = await toExportFile(project());
    const back = parseExportFile(JSON.stringify(file));
    expect(back.tatami).toEqual(project().tatami);
    expect(back.furniture[0]).toMatchObject({ type: "bathtub", auto: true, rotation: 90 });
  });

  it("다다미가 없던 예전 파일도 열린다", async () => {
    const file = await toExportFile(project());
    delete (file as { tatami?: unknown }).tatami;
    expect(parseExportFile(JSON.stringify(file)).tatami).toEqual([]);
  });

  it("도면 밖으로 나가는 다다미는 버리고, 크기가 0 이하이거나 너무 많으면 거절한다", async () => {
    const file = await toExportFile(project());
    const outside = { ...file, tatami: [{ x: 30, y: 2, w: 18, h: 9 }, ...file.tatami!] };
    expect(parseExportFile(JSON.stringify(outside)).tatami).toHaveLength(2);
    expect(() => parseExportFile(JSON.stringify({ ...file, tatami: [{ x: 1, y: 1, w: 0, h: 9 }] }))).toThrow();
    expect(() => parseExportFile(JSON.stringify({ ...file, tatami: Array(501).fill({ x: 1, y: 1, w: 2, h: 2 }) }))).toThrow();
    expect(() =>
      parseExportFile(JSON.stringify({ ...file, furniture: [{ ...file.furniture[0], auto: "yes" }] })),
    ).toThrow();
  });
});

describe("내보내기/가져오기: 집 안·집 밖 표시", () => {
  it("손으로 정한 집 안·집 밖을 그대로 옮기고, 없던 예전 파일은 빈 목록이다", async () => {
    const file = await toExportFile(project());
    expect(parseExportFile(JSON.stringify(file)).areaMarks).toEqual([{ x: 5, y: 6, outside: true }]);
    delete (file as { areaMarks?: unknown }).areaMarks;
    expect(parseExportFile(JSON.stringify(file)).areaMarks).toEqual([]);
  });

  it("도면 밖 표시는 버리고, 값이 틀렸거나 너무 많으면 거절한다", async () => {
    const file = await toExportFile(project());
    const marks = [{ x: W, y: 1, outside: false }, { x: -1, y: 1, outside: true }, { x: 1, y: 1, outside: false }];
    expect(parseExportFile(JSON.stringify({ ...file, areaMarks: marks })).areaMarks).toEqual([{ x: 1, y: 1, outside: false }]);
    expect(() => parseExportFile(JSON.stringify({ ...file, areaMarks: [{ x: 1, y: 1, outside: "yes" }] }))).toThrow();
    expect(() => parseExportFile(JSON.stringify({ ...file, areaMarks: Array(301).fill({ x: 1, y: 1, outside: true }) }))).toThrow();
  });
});
