import { useCallback, useRef, useState } from "react";
import type { AreaMark, Calibration, DetectParams, Door, Furniture, Project, Rect } from "../lib/types";
import { packMask, unpackMask } from "../lib/walls";

type Snapshot = {
  furniture: Furniture[];
  doors: Door[];
  tatami: Rect[];
  areaMarks: AreaMark[];
  calibration: Calibration | null;
  detect: DetectParams;
  wallHeight: number;
  windowSill: number;
  /** 1비트로 줄인 벽 마스크 */
  mask: { bits: Uint8Array; windows: Uint8Array | null };
};

const LIMIT = 40;

/**
 * 되돌리기·다시하기.
 * 벽 마스크는 바뀐 판(version)마다 한 번만 비트로 줄여 저장해 메모리를 아낀다.
 */
export function useHistory() {
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const packed = useRef<{ version: number; mask: Snapshot["mask"] } | null>(null);
  const last = useRef<{ key: string; at: number } | null>(null);
  const [, setTick] = useState(0);

  const snap = useCallback((p: Project, maskVersion: number): Snapshot => {
    if (!packed.current || packed.current.version !== maskVersion) {
      packed.current = { version: maskVersion, mask: packMask(p.mask.data) };
    }
    return {
      furniture: p.furniture,
      doors: p.doors,
      tatami: p.tatami,
      areaMarks: p.areaMarks,
      calibration: p.calibration,
      detect: p.detect,
      wallHeight: p.wallHeight,
      windowSill: p.windowSill,
      mask: packed.current.mask,
    };
  }, []);

  /** 바꾸기 직전 상태를 기록한다. key 가 같고 1.2초 안이면 하나로 합친다 (숫자 입력 등). */
  const push = useCallback(
    (p: Project, maskVersion: number, key?: string) => {
      const now = Date.now();
      if (key && last.current?.key === key && now - last.current.at < 1200) {
        last.current.at = now;
        return;
      }
      last.current = key ? { key, at: now } : null;
      undoStack.current.push(snap(p, maskVersion));
      if (undoStack.current.length > LIMIT) undoStack.current.shift();
      redoStack.current = [];
      setTick((t) => t + 1);
    },
    [snap],
  );

  const restore = (p: Project, s: Snapshot): Project => ({
    ...p,
    furniture: s.furniture,
    doors: s.doors,
    tatami: s.tatami,
    areaMarks: s.areaMarks,
    calibration: s.calibration,
    detect: s.detect,
    wallHeight: s.wallHeight,
    windowSill: s.windowSill,
    mask: { width: p.mask.width, height: p.mask.height, data: unpackMask(s.mask.bits, s.mask.windows, p.mask.width * p.mask.height) },
  });

  const undo = useCallback(
    (p: Project, maskVersion: number): Project | null => {
      const s = undoStack.current.pop();
      if (!s) return null;
      redoStack.current.push(snap(p, maskVersion));
      last.current = null;
      setTick((t) => t + 1);
      return restore(p, s);
    },
    [snap],
  );

  const redo = useCallback(
    (p: Project, maskVersion: number): Project | null => {
      const s = redoStack.current.pop();
      if (!s) return null;
      undoStack.current.push(snap(p, maskVersion));
      last.current = null;
      setTick((t) => t + 1);
      return restore(p, s);
    },
    [snap],
  );

  return {
    push,
    undo,
    redo,
    canUndo: undoStack.current.length > 0,
    canRedo: redoStack.current.length > 0,
  };
}
