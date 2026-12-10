#!/usr/bin/env python3
"""한롤 카탈로그(Catalog.json)와 Presets.md 2절 표를 만든다.

실제 렌즈·필름 자료(사양, 리뷰 측정값, 데이터시트 입상도)를 한 곳에 적고,
그레인 세기·크기는 HanrollCore의 FilmData와 같은 식으로 계산한다.
실행: python3 tools/make_catalog.py   (앱 루트 retro-camera/Hanroll 에서)
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CATALOG = ROOT / "Packages/HanrollCore/Sources/HanrollCore/Resources/Catalog.json"
PRESETS = ROOT / "Presets.md"

# ---------------------------------------------------------------- 렌즈
# vignetteEV: 최대 개방 모서리 감광(EV), vignetteEVStopped: 2스톱 이상 조였을 때 남는 감광
LENSES = [
    dict(id="lens_gr28", name="스냅 28", reference="Ricoh GR1 · GR 28mm f/2.8 (1996)",
         summary="얇은 고급 똑딱이의 선명한 28mm. 조여도 모서리가 살짝 어두워요",
         focalLength=28, maxAperture=2.8, minAperture=None, vignetteEV=1.0, vignetteEVStopped=0.7,
         edgeSoftness=0.1, chromaticAberration=0.0006, glow=0.0, camera=None),
    dict(id="lens_xa35", name="포켓 35", reference="Olympus XA · F.Zuiko 35mm f/2.8 (1979)",
         summary="손바닥만 한 레인지파인더의 35mm. 가장자리가 부드럽고 살짝 어두워요",
         focalLength=35, maxAperture=2.8, minAperture=22, vignetteEV=1.0, vignetteEVStopped=0.5,
         edgeSoftness=0.25, chromaticAberration=0.001, glow=0.1, camera=None),
    dict(id="lens_ql40", name="레인지 40", reference="Canon Canonet QL17 G-III · 40mm f/1.7 (1972)",
         summary="밝은 f/1.7 레인지파인더 렌즈. 개방에서는 무르고 f/2.8부터 또렷해요",
         focalLength=40, maxAperture=1.7, minAperture=16, vignetteEV=1.2, vignetteEVStopped=0.35,
         edgeSoftness=0.3, chromaticAberration=0.0012, glow=0.35, camera="back"),
    dict(id="lens_fd50", name="표준 50", reference="Canon FD 50mm f/1.4 S.S.C. (1973)",
         summary="밝은 표준 렌즈. 개방에서 모서리가 어둡고 살짝 번지며 f/2.8부터 깨끗해요",
         focalLength=50, maxAperture=1.4, minAperture=16, vignetteEV=1.5, vignetteEVStopped=0.25,
         edgeSoftness=0.2, chromaticAberration=0.0012, glow=0.25, camera="back"),
    dict(id="lens_h58", name="올드 58", reference="KMZ Helios 44-2 · 58mm f/2",
         summary="개방에서 부드럽고 모서리가 어두운 옛 소련 표준 렌즈. f/4부터 선명해요",
         focalLength=58, maxAperture=2.0, minAperture=16, vignetteEV=1.1, vignetteEVStopped=0.2,
         edgeSoftness=0.35, chromaticAberration=0.0012, glow=0.3, camera="back"),
    dict(id="lens_j85", name="인물 85", reference="Jupiter-9 · 85mm f/2 (조나 설계)",
         summary="개방에서 은은하게 빛이 번지는 인물 렌즈. 배경이 크게 흐려져요",
         focalLength=85, maxAperture=2.0, minAperture=16, vignetteEV=1.6, vignetteEVStopped=0.2,
         edgeSoftness=0.35, chromaticAberration=0.0008, glow=0.5, camera="back"),
    dict(id="lens_fs30", name="일회용 30", reference="Kodak FunSaver · 30mm f/10 플라스틱 렌즈",
         summary="조리개가 f/10으로 고정된 일회용 카메라. 거의 다 선명하고 모서리가 어둡고 물러요",
         focalLength=30, maxAperture=10, minAperture=10, vignetteEV=1.6, vignetteEVStopped=1.6,
         edgeSoftness=0.7, chromaticAberration=0.003, glow=0.15, camera=None),
]

# ---------------------------------------------------------------- 필름
def grain_from_pgi(pgi):
    return min(max(0.15 + (pgi - 25) * 0.011, 0.05), 1)

def grain_from_rms(rms):
    return min(max(0.5 * rms / 17, 0.05), 1)

def grain_size(a):
    return 0.0004 + 0.0004 * (a / 0.5)

def curve(b, w, m, c, sh=0.0, mid=0.0, hi=0.0):
    """5점 톤 커브. b 검정, w 흰색, m 중간, c S자 세기, sh/mid/hi 채널별 이동"""
    q1 = (b + m) / 2 - 0.04 * c + sh
    q3 = (m + w) / 2 + 0.04 * c + hi
    pts = [[0, b + sh * 0.5], [0.25, q1], [0.5, m + mid], [0.75, q3], [1, w + hi * 0.5]]
    out = []
    for x, y in pts:
        out.append([x, round(min(max(y, 0), 1), 3)])
    return out

def rgb(b, w, m, c, r=(0, 0, 0), g=(0, 0, 0), bl=(0, 0, 0)):
    """r/g/bl = (암부, 중간, 밝은 부분) 채널 이동"""
    return {"r": curve(b, w, m, c, *r), "g": curve(b, w, m, c, *g), "b": curve(b, w, m, c, *bl)}

# kind: neg(컬러 네거티브, 인화 때 광원 색 대부분 보정 → cast 0.35),
#       tungsten(영화용 텅스텐 네거티브 → 0.5), slide(슬라이드, 보정 없음 → 0.85), bw(흑백 → 0)
CAST = {"neg": 0.35, "tungsten": 0.5, "slide": 0.85, "bw": 0.0}

LOOKS = [
    dict(id="film_vivid100", name="선명 100", reference="Kodak Ektar 100", kind="neg", iso=100, pgi=24,
         summary="입자가 가장 고운 편인 고채도 컬러 네거티브. 풍경·여행에",
         temperatureShift=100, tint=0, contrast=1.12, highlightRolloff=0.35, exposureOffset=0,
         saturation=1.3, halation=0.08, grainChroma=0.3,
         shadowTint=[-0.005, 0.0, 0.01], highlightTint=[0.02, 0.01, -0.01],
         curves=rgb(0.02, 0.99, 0.5, 0.6, r=(0, 0.005, 0.01), bl=(0.01, 0, -0.01))),
    dict(id="film_natural160", name="자연 160", reference="Kodak Portra 160", kind="neg", iso=160, pgi=28,
         summary="낮은 채도와 부드러운 대비로 피부색이 자연스러운 인물용 네거티브",
         temperatureShift=150, tint=1, contrast=0.95, highlightRolloff=0.65, exposureOffset=0,
         saturation=0.9, halation=0.08, grainChroma=0.3,
         shadowTint=[0.0, 0.0, 0.005], highlightTint=[0.02, 0.01, -0.005],
         curves=rgb(0.04, 0.97, 0.52, -0.2, r=(0, 0.005, 0.01), bl=(0.005, 0, -0.01))),
    dict(id="film_natural400", name="자연 400", reference="Kodak Portra 400", kind="neg", iso=400, pgi=37,
         summary="넓은 관용도와 따뜻한 피부색의 인물용 네거티브. 실내외 두루",
         temperatureShift=200, tint=2, contrast=0.98, highlightRolloff=0.65, exposureOffset=0,
         saturation=0.95, halation=0.1, grainChroma=0.3,
         shadowTint=[0.0, 0.005, 0.01], highlightTint=[0.025, 0.012, -0.01],
         curves=rgb(0.045, 0.97, 0.52, -0.1, r=(0, 0.008, 0.012), bl=(0.008, 0, -0.012))),
    dict(id="film_natural800", name="자연 800", reference="Kodak Portra 800", kind="neg", iso=800, pgi=48,
         summary="어두운 곳에서도 쓰는 고감도 인물용 네거티브. 입자가 보이기 시작해요",
         temperatureShift=250, tint=2, contrast=1.0, highlightRolloff=0.6, exposureOffset=0,
         saturation=1.0, halation=0.12, grainChroma=0.35,
         shadowTint=[0.005, 0.005, 0.015], highlightTint=[0.03, 0.012, -0.015],
         curves=rgb(0.05, 0.97, 0.52, 0.0, r=(0, 0.01, 0.015), bl=(0.01, 0, -0.015))),
    dict(id="film_gold200", name="금빛 200", reference="Kodak Gold 200", kind="neg", iso=200, pgi=44,
         summary="노랗고 따뜻한 색의 대중 컬러 네거티브. 햇살 좋은 날에",
         temperatureShift=400, tint=3, contrast=1.05, highlightRolloff=0.45, exposureOffset=0,
         saturation=1.15, halation=0.12, grainChroma=0.35,
         shadowTint=[0.01, 0.0, -0.015], highlightTint=[0.045, 0.02, -0.035],
         curves=rgb(0.035, 0.98, 0.52, 0.2, r=(0.005, 0.015, 0.02), g=(0, 0.005, 0.01), bl=(-0.005, -0.01, -0.03))),
    dict(id="film_daily400", name="일상 400", reference="Kodak UltraMax 400", kind="neg", iso=400, pgi=46,
         summary="진한 색과 또렷한 대비의 대중 고감도 네거티브. 일회용 카메라 느낌",
         temperatureShift=250, tint=-3, contrast=1.1, highlightRolloff=0.4, exposureOffset=0,
         saturation=1.15, halation=0.15, grainChroma=0.4,
         shadowTint=[-0.01, 0.015, 0.0], highlightTint=[0.035, 0.015, -0.025],
         curves=rgb(0.035, 0.98, 0.51, 0.3, r=(-0.005, 0.01, 0.015), g=(0.01, 0.005, 0), bl=(0, -0.005, -0.02))),
    dict(id="film_tungsten800", name="텅스텐 800", reference="CineStill 800T (Kodak Vision3 500T 기반, 렘젯 제거)",
         kind="tungsten", balance=3200, iso=800, pgi=None, grainEstimateFrom=48,
         summary="텅스텐 조명(3200K)에 맞춘 영화 필름. 밝은 빛 둘레에 붉은 번짐이 생겨요",
         temperatureShift=0, tint=-2, contrast=1.05, highlightRolloff=0.4, exposureOffset=0,
         saturation=1.0, halation=0.85, grainChroma=0.4,
         shadowTint=[-0.02, 0.0, 0.025], highlightTint=[0.02, 0.0, 0.0],
         curves=rgb(0.04, 0.97, 0.5, 0.1, r=(-0.01, 0, 0.01), bl=(0.015, 0.005, 0))),
    dict(id="film_slide50", name="풍경 50", reference="Fujifilm Velvia 50", kind="slide", iso=50, rms=8,
         summary="매우 진한 색과 대비의 슬라이드 필름. 관용도가 좁아 밝은 곳이 쉽게 날아가요",
         temperatureShift=50, tint=4, contrast=1.3, highlightRolloff=0.05, exposureOffset=-0.15,
         saturation=1.45, halation=0.04, grainChroma=0.25,
         shadowTint=[0.0, -0.01, 0.015], highlightTint=[0.01, 0.0, -0.005],
         curves=rgb(0.0, 1.0, 0.48, 0.9, bl=(0.01, 0, 0))),
    dict(id="film_slide100", name="슬라이드 100", reference="Fujifilm Provia 100F", kind="slide", iso=100, rms=8,
         summary="중립적인 색과 또렷한 대비의 표준 슬라이드 필름",
         temperatureShift=0, tint=0, contrast=1.2, highlightRolloff=0.1, exposureOffset=-0.1,
         saturation=1.15, halation=0.04, grainChroma=0.25,
         shadowTint=[0.0, 0.0, 0.01], highlightTint=[0.0, 0.0, 0.0],
         curves=rgb(0.01, 1.0, 0.49, 0.6)),
    dict(id="film_clear100", name="맑은 100", reference="Kodak Ektachrome E100", kind="slide", iso=100, rms=8,
         summary="깨끗하고 살짝 차가운 색의 슬라이드 필름",
         temperatureShift=-100, tint=-1, contrast=1.18, highlightRolloff=0.1, exposureOffset=-0.1,
         saturation=1.12, halation=0.04, grainChroma=0.25,
         shadowTint=[-0.005, 0.0, 0.015], highlightTint=[-0.005, 0.0, 0.01],
         curves=rgb(0.01, 1.0, 0.5, 0.5, bl=(0.01, 0.005, 0.005))),
    dict(id="film_bw400", name="흑백 400", reference="Kodak Tri-X 400", kind="bw", iso=400, rms=17,
         summary="굵은 입자와 힘 있는 대비의 고전 흑백 필름",
         temperatureShift=0, tint=0, contrast=1.15, highlightRolloff=0.35, exposureOffset=0,
         saturation=0.0, halation=0.0, grainChroma=0.0,
         shadowTint=[0.0, 0.0, 0.0], highlightTint=[0.0, 0.0, 0.0],
         curves=rgb(0.03, 0.98, 0.5, 0.5)),
    dict(id="film_bwfine400", name="고운 흑백 400", reference="Kodak T-Max 400", kind="bw", iso=400, rms=10,
         summary="평판 입자로 입자가 고운 흑백 필름. 계조가 매끄러워요",
         temperatureShift=0, tint=0, contrast=1.05, highlightRolloff=0.45, exposureOffset=0,
         saturation=0.0, halation=0.0, grainChroma=0.0,
         shadowTint=[0.0, 0.0, 0.0], highlightTint=[0.0, 0.0, 0.0],
         curves=rgb(0.02, 0.99, 0.5, 0.2)),
]


def fmt(x):
    if x is None:
        return "–"
    if isinstance(x, float) and x.is_integer():
        return str(int(x))
    return str(x)


def build():
    lenses = []
    for l in LENSES:
        d = {k: l[k] for k in ["id", "name", "summary", "reference", "focalLength", "maxAperture"]}
        if l["minAperture"] is not None:
            d["minAperture"] = l["minAperture"]
        for k in ["vignetteEV", "vignetteEVStopped", "edgeSoftness", "chromaticAberration", "glow"]:
            d[k] = l[k]
        if l["camera"]:
            d["camera"] = l["camera"]
        lenses.append(d)

    looks = []
    for f in LOOKS:
        if f.get("pgi") is not None:
            a = grain_from_pgi(f["pgi"])
        elif f.get("rms") is not None:
            a = grain_from_rms(f["rms"])
        else:
            a = grain_from_pgi(f["grainEstimateFrom"])
        a = round(a, 3)
        d = {k: f[k] for k in ["id", "name", "summary", "reference", "temperatureShift", "tint", "contrast",
                               "highlightRolloff", "exposureOffset", "iso", "saturation"]}
        d["grainSize"] = round(grain_size(a), 5)
        d["grainIntensity"] = a
        d["grainChroma"] = f["grainChroma"]
        d["halation"] = f["halation"]
        d["shadowTint"] = f["shadowTint"]
        d["highlightTint"] = f["highlightTint"]
        if f["kind"] != "bw":
            d["balanceKelvin"] = f.get("balance", 5500)
        d["castStrength"] = CAST[f["kind"]]
        if f.get("pgi") is not None:
            d["printGrainIndex"] = f["pgi"]
        if f.get("rms") is not None:
            d["rmsGranularity"] = f["rms"]
        d["curves"] = f["curves"]
        looks.append(d)
    return {"version": 3, "lenses": lenses, "looks": looks}


def write_json(cat):
    lines = ['{', '  "version": 3,', '  "lenses": [']
    for i, l in enumerate(cat["lenses"]):
        lines.append("    " + json.dumps(l, ensure_ascii=False) + ("," if i < len(cat["lenses"]) - 1 else ""))
    lines += ['  ],', '  "looks": [']
    for i, f in enumerate(cat["looks"]):
        curves = f.pop("curves")
        body = json.dumps(f, ensure_ascii=False)[:-1]
        c = ',\n      "curves": {\n' + ",\n".join(
            f'        "{ch}": {json.dumps(curves[ch])}' for ch in "rgb") + " } }"
        f["curves"] = curves
        lines.append("    " + body + c + ("," if i < len(cat["looks"]) - 1 else ""))
    lines += ['  ]', '}', '']
    CATALOG.write_text("\n".join(lines), encoding="utf-8")


def tables(cat):
    lens_rows = ["| id | 이름 | 참고 렌즈 | focalLength | maxAperture | minAperture | vignetteEV | vignetteEVStopped | edgeSoftness | chromaticAberration | glow | camera |",
                 "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for l in cat["lenses"]:
        lens_rows.append("| " + " | ".join([l["id"], l["name"], l["reference"], fmt(l["focalLength"]), fmt(l["maxAperture"]),
                                            fmt(l.get("minAperture")), fmt(l["vignetteEV"]), fmt(l["vignetteEVStopped"]),
                                            fmt(l["edgeSoftness"]), fmt(l["chromaticAberration"]), fmt(l["glow"]),
                                            l.get("camera", "both")]) + " |")
    look_rows = ["| id | 이름 | 참고 필름 | iso | 입자 자료 | grainIntensity | grainSize | grainChroma | balanceKelvin | castStrength | saturation | contrast | temperatureShift | tint | highlightRolloff | exposureOffset | halation |",
                 "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for f in cat["looks"]:
        if "printGrainIndex" in f:
            g = f"PGI {fmt(f['printGrainIndex'])}"
        elif "rmsGranularity" in f:
            g = f"RMS {fmt(f['rmsGranularity'])}"
        else:
            g = "–"
        look_rows.append("| " + " | ".join([f["id"], f["name"], f["reference"], fmt(f["iso"]), g, fmt(f["grainIntensity"]),
                                             fmt(f["grainSize"]), fmt(f["grainChroma"]), fmt(f.get("balanceKelvin")),
                                             fmt(f["castStrength"]), fmt(f["saturation"]), fmt(f["contrast"]),
                                             fmt(f["temperatureShift"]), fmt(f["tint"]), fmt(f["highlightRolloff"]),
                                             fmt(f["exposureOffset"]), fmt(f["halation"])]) + " |")
    return "\n".join(lens_rows), "\n".join(look_rows)


def replace_between(text, tag, content):
    start, end = f"<!-- {tag}:start -->", f"<!-- {tag}:end -->"
    a, b = text.index(start) + len(start), text.index(end)
    return text[:a] + "\n" + content + "\n" + text[b:]


if __name__ == "__main__":
    cat = build()
    write_json(cat)
    lens_table, look_table = tables(cat)
    md = PRESETS.read_text(encoding="utf-8")
    md = replace_between(md, "catalog:lenses", lens_table)
    md = replace_between(md, "catalog:looks", look_table)
    PRESETS.write_text(md, encoding="utf-8")
    print("Catalog.json, Presets.md 갱신")
