import { AppWindow, ArrowLeftRight, ArrowUpDown, BrickWall, Brush, Copy, DoorOpen, Eraser, Hand, PenLine, RotateCcw, RotateCw, Sun, Trash2 } from "lucide-react";
import { useState } from "react";
import { CATALOG, CATEGORIES, COLOR_SWATCHES, SIZE_LIMITS, type CatalogItem, type Category } from "../lib/catalog";
import { formatMeters, isPlausibleScale, planSizeMeters } from "../lib/scale";
import type { DetectParams, Door, Furniture, Point, WallStyle } from "../lib/types";
import type { Tool } from "./PlanCanvas";
import { Button, NumberField, Notice, Segmented, Slider, cn } from "./ui";

const STYLE_NAMES: Record<Exclude<WallStyle, "auto">, string> = { filled: "칠한 벽", outline: "두 줄 선", lines: "가는 선" };

export function PanelTitle({ step, title, children }: { step: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <p className="text-[13px] font-semibold text-accent">{step}단계</p>
      <h2 className="text-[18px] font-semibold leading-tight">{title}</h2>
      {children && <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{children}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. 축척
// ---------------------------------------------------------------------------

export function ScalePanel({
  a,
  b,
  lengthMm,
  cmPx,
  width,
  height,
  onLength,
  onReset,
  onNext,
}: {
  a: Point | null;
  b: Point | null;
  lengthMm: number;
  cmPx: number | null;
  width: number;
  height: number;
  onLength: (mm: number) => void;
  onReset: () => void;
  onNext: () => void;
}) {
  const size = cmPx ? planSizeMeters(width, height, cmPx) : null;
  const plausible = cmPx ? isPlausibleScale(cmPx, width, height) : true;
  return (
    <div>
      <PanelTitle step={1} title="축척 맞추기">
        도면에 적힌 치수선(예: 3,300)의 양 끝을 차례로 눌러 주세요. 점은 끌어서 옮길 수 있어요.
        {/* 키보드가 없는 휴대폰·태블릿 화면에서는 두 손가락 안내를 보여 준다 */}
        <span className="hidden lg:inline">스페이스바를 누른 채 끌면 도면을 옮겨요.</span>
        <span className="lg:hidden">두 손가락으로 끌면 도면을 옮기고, 벌리면 확대해요.</span>
      </PanelTitle>

      <ol className="mb-3 grid grid-cols-2 gap-2 text-[14px]">
        {(
          [
            ["A", a],
            ["B", b],
          ] as const
        ).map(([name, p]) => (
          <li
            key={name}
            className={cn(
              "flex h-10 items-center gap-2 rounded-lg border px-3",
              p ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-ink-3",
            )}
          >
            <span className="font-semibold">{name}</span>
            {p ? "찍음" : "도면을 눌러 찍기"}
          </li>
        ))}
      </ol>

      <NumberField
        id="calib-length"
        label="두 점 사이 실제 길이"
        value={lengthMm}
        min={1}
        max={100000}
        unit="mm"
        onChange={onLength}
      />

      <div className="mt-3 space-y-2">
        {size && (
          <p className="tabular text-[14px] text-ink-2">
            1px = {cmPx!.toFixed(2)}cm · 도면 전체 약 {formatMeters(size.w)} × {formatMeters(size.h)}
          </p>
        )}
        {!plausible && <Notice tone="warn">도면 크기가 너무 크거나 작아요. 점 위치와 길이(mm)를 확인해 주세요.</Notice>}
      </div>

      <div className="mt-4 flex gap-2">
        <Button onClick={onReset} disabled={!a && !b}>
          다시 찍기
        </Button>
        <Button variant="primary" className="flex-1" onClick={onNext} disabled={!cmPx}>
          다음: 벽 확인
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. 벽
// ---------------------------------------------------------------------------

export function WallsPanel({
  tool,
  onTool,
  brushCm,
  onBrushCm,
  wallCm,
  onWallCm,
  showWalls,
  onShowWalls,
  detect,
  onDetect,
  detecting,
  usedStyle,
  usedThreshold,
  manualEdits,
  onRedetect,
  onNext,
  doorCount,
  selectedDoor,
  onDoorFlipSide,
  onDoorFlipHinge,
  onDoorDelete,
  tatamiCount,
  tubCount,
  fittingNames,
  onClearTatami,
  onClearFittings,
  areaLeaked,
  areaMarkCount,
  onClearAreaMarks,
}: {
  /** 집 밖 도구: 자동으로 집 밖을 가리지 못했는가, 손으로 바꾼 칸 수 */
  areaLeaked: boolean;
  areaMarkCount: number;
  onClearAreaMarks: () => void;
  /** 찾은 다다미 장 수, 자동으로 놓은 욕조 수, 자동으로 놓은 설비(변기·세면대 등) 이름들 */
  tatamiCount: number;
  tubCount: number;
  fittingNames: string[];
  onClearTatami: () => void;
  /** 자동으로 놓은 설비를 뺀다 */
  onClearFittings: () => void;
  doorCount: number;
  selectedDoor: Door | null;
  onDoorFlipSide: () => void;
  onDoorFlipHinge: () => void;
  onDoorDelete: () => void;
  tool: Tool;
  onTool: (t: Tool) => void;
  brushCm: number;
  onBrushCm: (v: number) => void;
  wallCm: number;
  onWallCm: (v: number) => void;
  showWalls: boolean;
  onShowWalls: (v: boolean) => void;
  detect: DetectParams;
  onDetect: (d: DetectParams) => void;
  detecting: boolean;
  usedStyle: Exclude<WallStyle, "auto"> | null;
  /** 자동이 실제로 쓴 어두운 정도 (연한 회색 벽 도면이면 슬라이더 값보다 높다) */
  usedThreshold: number | null;
  manualEdits: boolean;
  onRedetect: () => void;
  onNext: () => void;
}) {
  const [open, setOpen] = useState(false);
  const style = detect.style ?? "auto";
  /** 자동이 슬라이더와 다른 어두운 정도를 골랐으면 그 값 */
  const autoThreshold = style === "auto" && usedThreshold !== null && usedThreshold !== detect.threshold ? usedThreshold : null;
  return (
    <div>
      <PanelTitle step={2} title="벽 확인하고 고치기">
        <span className="font-medium text-accent">파란색</span>이 3D로 세울 벽,{" "}
        <span className="font-medium text-[#0b84ba]">하늘색</span>이 창문,{" "}
        <span className="font-medium text-[#b45f06]">주황색</span>이 여닫는 문이에요. 빠진 곳은 그리고, 잘못 잡힌 곳은 지워 주세요.
      </PanelTitle>

      <Segmented
        label="벽 도구"
        value={tool}
        onChange={onTool}
        options={[
          { value: "pan", label: "이동", icon: <Hand className="size-4" /> },
          { value: "wall", label: "벽", icon: <PenLine className="size-4" /> },
          { value: "window", label: "창문", icon: <AppWindow className="size-4" /> },
          { value: "door", label: "문", icon: <DoorOpen className="size-4" /> },
          { value: "brush", label: "칠하기", icon: <Brush className="size-4" /> },
          { value: "erase", label: "지우기", icon: <Eraser className="size-4" /> },
          { value: "area", label: "집 밖", icon: <Sun className="size-4" /> },
        ]}
      />

      <div className="mt-3">
        {tool === "wall" && (
          <Slider label="벽 두께" value={wallCm} min={5} max={40} unit="cm" onChange={onWallCm} hint="끌어서 벽을 그려요. 수평·수직에 가까우면 맞춰 줘요." />
        )}
        {tool === "window" && (
          <Slider label="창문 두께" value={wallCm} min={5} max={40} unit="cm" onChange={onWallCm} hint="벽 틈을 따라 끌면 창문이 돼요. 벽 위에 그으면 그 부분이 창문으로 바뀌어요." />
        )}
        {(tool === "brush" || tool === "erase") && (
          <Slider label="붓 크기" value={brushCm} min={2} max={60} unit="cm" onChange={onBrushCm} />
        )}
        {tool === "pan" && (
          <p className="text-[14px] text-ink-3">
            끌어서 도면을 옮기고, 두 손가락이나 휠로 확대해요.
            <span className="hidden lg:inline"> 다른 도구에서도 스페이스바를 누른 채 끌면 옮겨져요.</span>
            <span className="lg:hidden"> 다른 도구에서도 두 손가락으로 끌면 옮겨져요.</span>
          </p>
        )}
        {tool === "area" && (
          <div className="space-y-2">
            <p className="text-[14px] text-ink-2">
              <span className="font-medium text-[#9a6a2c]">마루색</span>은 집 안,{" "}
              <span className="font-medium text-ink">회색</span>은 집 밖이에요. 걸어볼 때 집 밖은 시멘트 바닥에 천장이 없어요. 칸을 누르면 집 안과 집 밖이 바뀌어요.
            </p>
            {areaLeaked && <Notice tone="warn">벽 틈이 커서 집 밖을 자동으로 가리지 못했어요. 발코니 같은 집 밖 칸을 눌러 주세요.</Notice>}
            <p className="text-[13px] text-ink-3">방이 바깥과 함께 바뀌면 빠진 벽·창문·문을 먼저 그려 주세요.</p>
            {areaMarkCount > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-ink-3">손으로 바꾼 칸 {areaMarkCount}개</span>
                <Button size="sm" onClick={onClearAreaMarks}>
                  자동으로 되돌리기
                </Button>
              </div>
            )}
          </div>
        )}
        {tool === "door" && (
          <div className="space-y-2">
            <p className="text-[14px] text-ink-3">
              벽 틈의 경첩 쪽 끝에서 반대쪽 끝까지 끌면 문이 생겨요. 문을 누르면 고를 수 있어요. 찾은 문 {doorCount}개
            </p>
            {selectedDoor && (
              <div role="group" aria-label="고른 문" className="grid grid-cols-3 gap-2">
                <Button size="sm" onClick={onDoorFlipSide}>
                  <ArrowUpDown className="size-4" /> 여는 쪽
                </Button>
                <Button size="sm" onClick={onDoorFlipHinge}>
                  <ArrowLeftRight className="size-4" /> 경첩
                </Button>
                <Button size="sm" variant="danger" onClick={onDoorDelete}>
                  <Trash2 className="size-4" /> 문 삭제
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <label className="mt-3 flex h-10 items-center justify-between">
        <span className="text-[14px] font-medium">벽·창문 표시</span>
        <input type="checkbox" checked={showWalls} onChange={(e) => onShowWalls(e.target.checked)} className="size-5 accent-[var(--color-accent)]" />
      </label>

      {(tatamiCount > 0 || tubCount > 0 || fittingNames.length > 0) && (
        <div role="status" className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-accent-soft px-3 py-2 text-[13px] leading-snug text-accent-ink">
          <span>
            {/* 마지막 낱말이 '개'(받침 없음)면 '를', '장'이면 '을' */}
            도면에서{" "}
            {[
              tatamiCount > 0 && `다다미 ${tatamiCount}장`,
              tubCount > 0 && `욕조 ${tubCount}개`,
              fittingNames.length > 0 && `${[...new Set(fittingNames)].join("·")} ${fittingNames.length}개`,
            ]
              .filter(Boolean)
              .join(", ")}
            {tubCount > 0 || fittingNames.length > 0 ? "를" : "을"} 찾아 3D에 놓았어요.
          </span>
          <span className="flex shrink-0 flex-col gap-1">
            {tatamiCount > 0 && (
              <Button size="sm" onClick={onClearTatami}>
                다다미 빼기
              </Button>
            )}
            {fittingNames.length > 0 && (
              <Button size="sm" onClick={onClearFittings}>
                설비 빼기
              </Button>
            )}
          </span>
        </div>
      )}

      <div className="mt-2 rounded-xl border border-line">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex h-11 w-full items-center justify-between px-3 text-[14px] font-medium"
        >
          자동으로 다시 찾기
          <span className="text-ink-3">{open ? "접기" : "펼치기"}</span>
        </button>
        {open && (
          <div className="space-y-4 border-t border-line p-3">
            <div>
              <Segmented
                label="벽 모양"
                value={style}
                onChange={(v) => onDetect({ ...detect, style: v })}
                options={[
                  { value: "auto", label: "자동" },
                  { value: "filled", label: "칠한 벽" },
                  { value: "outline", label: "두 줄 선" },
                  { value: "lines", label: "가는 선" },
                ]}
              />
              <p className="mt-1.5 text-[13px] text-ink-3">
                벽을 진하게 칠한 도면은 칠한 벽, 벽을 얇은 선 두 줄로 그린 도면(일본·CAD 도면)은 두 줄 선이에요. 작은 광고
                사진처럼 벽이 글자만큼 가는 선이면 가는 선을 고르세요.
                {style === "auto" && usedStyle && ` 지금은 ${STYLE_NAMES[usedStyle]}${autoThreshold ? `(어두운 정도 ${autoThreshold})` : ""}으로 찾았어요.`}
              </p>
            </div>
            <Slider
              label="어두운 정도"
              value={detect.threshold}
              min={30}
              max={230}
              onChange={(v) => onDetect({ ...detect, threshold: v })}
              hint={
                autoThreshold
                  ? `자동은 벽을 연한 회색으로 칠한 도면이라 ${autoThreshold}로 올려 찾았어요. 이 값 그대로 쓰려면 벽 모양을 칠한 벽으로 고르세요.`
                  : "벽이 덜 잡히면 올리고, 글자까지 잡히면 내려요."
              }
            />
            <Slider
              label="최소 벽 두께"
              value={detect.minThicknessCm}
              min={2}
              max={30}
              unit="cm"
              onChange={(v) => onDetect({ ...detect, minThicknessCm: v })}
              hint="칠한 벽에서, 이보다 얇은 선(문, 창문, 치수선)은 벽에서 뺍니다."
            />
            <Slider
              label="색 허용"
              value={Math.round(detect.maxSaturation * 100)}
              min={0}
              max={60}
              unit="%"
              onChange={(v) => onDetect({ ...detect, maxSaturation: v / 100 })}
              hint="벽이 색으로 칠해진 도면이면 올려요."
            />
            {manualEdits && <Notice tone="warn">다시 찾으면 직접 고친 벽이 사라져요. (되돌리기로 복구할 수 있어요)</Notice>}
            <Button className="w-full" onClick={onRedetect} disabled={detecting}>
              {detecting ? "찾는 중…" : "이 설정으로 다시 찾기"}
            </Button>
          </div>
        )}
      </div>

      <Button variant="primary" className="mt-4 w-full" onClick={onNext}>
        다음: 가구 놓기
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. 가구
// ---------------------------------------------------------------------------

export function Catalog({ onAdd }: { onAdd: (item: CatalogItem) => void }) {
  const [category, setCategory] = useState<Category>("bed");
  const items = CATALOG.filter((c) => c.category === category);
  return (
    <div>
      <div role="tablist" aria-label="가구 종류" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={category === c.id}
            onClick={() => setCategory(c.id)}
            className={cn(
              "h-9 shrink-0 rounded-full px-3.5 text-[14px] font-medium transition-colors",
              category === c.id ? "bg-ink text-white" : "bg-raised text-ink-2 hover:text-ink",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-2">
        {items.map((item) => (
          <li key={item.name}>
            <button
              type="button"
              onClick={() => onAdd(item)}
              className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface p-2.5 text-left transition-colors hover:border-accent"
            >
              <span aria-hidden className="size-8 shrink-0 rounded-md border border-black/10" style={{ background: item.color }} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium">{item.name}</span>
                <span className="tabular block text-[12px] text-ink-3">
                  {item.w}×{item.d}cm
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Inspector({
  item,
  conflict,
  onChange,
  onSnap,
  onDuplicate,
  onDelete,
  onClose,
}: {
  item: Furniture;
  conflict: boolean;
  onChange: (patch: Partial<Furniture>, key: string) => void;
  /** 가장 가까운 벽에 붙인다. 붙일 벽이 없으면 false */
  onSnap: () => boolean;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const rotate = (d: number) => onChange({ rotation: (((item.rotation + d) % 360) + 360) % 360 }, `rot-${item.id}-${Date.now()}`);
  const [snapFailed, setSnapFailed] = useState(false);
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">가구 이름</span>
          <input
            value={item.name}
            maxLength={40}
            onChange={(e) => onChange({ name: e.target.value }, `name-${item.id}`)}
            onBlur={(e) => !e.target.value.trim() && onChange({ name: "가구" }, `name-${item.id}`)}
            className="h-10 w-full rounded-lg border border-transparent px-1 text-[18px] font-semibold hover:border-line focus:border-accent focus:outline-none"
          />
        </label>
        <Button size="sm" variant="ghost" onClick={onClose}>
          완료
        </Button>
      </div>

      {conflict && <Notice tone="danger">벽이나 다른 가구와 겹쳐요. 위치나 크기를 조정해 보세요.</Notice>}

      <div className="mt-3 grid grid-cols-3 gap-2">
        <NumberField id="f-w" label="가로" unit="cm" value={item.w} min={SIZE_LIMITS.min} max={SIZE_LIMITS.max} onChange={(v) => onChange({ w: v }, `w-${item.id}`)} />
        <NumberField id="f-d" label="세로(깊이)" unit="cm" value={item.d} min={SIZE_LIMITS.min} max={SIZE_LIMITS.max} onChange={(v) => onChange({ d: v }, `d-${item.id}`)} />
        <NumberField id="f-h" label="높이" unit="cm" value={item.h} min={SIZE_LIMITS.min} max={SIZE_LIMITS.max} onChange={(v) => onChange({ h: v }, `h-${item.id}`)} />
      </div>

      <div className="mt-3 grid grid-cols-3 items-end gap-2">
        <NumberField
          id="f-e"
          label="바닥에서"
          unit="cm"
          value={item.elevation ?? 0}
          min={0}
          max={300}
          onChange={(v) => onChange({ elevation: v || undefined }, `e-${item.id}`)}
        />
        <Button className="col-span-2" onClick={() => setSnapFailed(!onSnap())}>
          <BrickWall className="size-4" /> 벽에 붙이기
        </Button>
      </div>
      {snapFailed && <p className="mt-1 text-[13px] text-ink-3">가까이(60cm 안)에 붙일 벽이 없어요. 벽 쪽으로 옮겨 주세요.</p>}

      <div className="mt-3">
        <p className="text-[13px] font-medium text-ink-2">방향</p>
        <div className="mt-1 flex items-center gap-2">
          <Button size="sm" onClick={() => rotate(-15)} aria-label="왼쪽으로 15도">
            <RotateCcw className="size-4" /> 15°
          </Button>
          <span className="tabular w-12 text-center text-[15px] font-medium">{item.rotation}°</span>
          <Button size="sm" onClick={() => rotate(15)} aria-label="오른쪽으로 15도">
            <RotateCw className="size-4" /> 15°
          </Button>
          <Button size="sm" onClick={() => rotate(90)}>
            90° 돌리기
          </Button>
        </div>
      </div>

      <div className="mt-3">
        <p className="text-[13px] font-medium text-ink-2">색</p>
        <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="가구 색">
          {COLOR_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={item.color === c}
              aria-label={c}
              onClick={() => onChange({ color: c }, `color-${item.id}-${c}`)}
              className={cn("size-8 rounded-full border border-black/10", item.color === c && "ring-2 ring-accent ring-offset-2")}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={onDuplicate}>
          <Copy className="size-4" /> 복제
        </Button>
        <Button variant="danger" className="flex-1" onClick={onDelete}>
          <Trash2 className="size-4" /> 삭제
        </Button>
      </div>
      <p className="mt-3 text-[13px] text-ink-3">
        도면에서 가구를 끌어 옮기고, 위쪽 동그라미를 돌려 방향을 바꿔요.
        {item.mount === "wall" && " 벽 가까이 놓으면 벽에 붙어요."}
      </p>
    </div>
  );
}

export function PlacedList({
  items,
  conflicts,
  onSelect,
}: {
  items: Furniture[];
  conflicts: Set<string>;
  onSelect: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <details className="mt-4 rounded-xl border border-line">
      <summary className="flex h-11 cursor-pointer items-center justify-between px-3 text-[14px] font-medium">
        놓은 가구 {items.length}개
        {conflicts.size > 0 && <span className="text-[13px] text-danger">겹침 {conflicts.size}</span>}
      </summary>
      <ul className="border-t border-line py-1">
        {items.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => onSelect(f.id)}
              className="flex h-10 w-full items-center gap-2 px-3 text-left text-[14px] hover:bg-raised"
            >
              <span aria-hidden className="size-3 rounded-sm" style={{ background: f.color }} />
              <span className="flex-1 truncate">{f.name}</span>
              {conflicts.has(f.id) && <span className="text-[12px] text-danger">겹침</span>}
              <span className="tabular text-[12px] text-ink-3">
                {f.w}×{f.d}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
