/** 가구 종류. 크기는 cm, 국내에서 흔한 제품 치수를 기본값으로 둔다. */
export type CatalogItem = {
  type: string;
  name: string;
  category: Category;
  w: number;
  d: number;
  h: number;
  color: string;
};

export type Category = "bed" | "living" | "dining" | "work" | "storage" | "etc";

export const CATEGORIES: { id: Category; name: string }[] = [
  { id: "bed", name: "침실" },
  { id: "living", name: "거실" },
  { id: "dining", name: "주방" },
  { id: "work", name: "작업" },
  { id: "storage", name: "수납" },
  { id: "etc", name: "기타" },
];

export const CATALOG: CatalogItem[] = [
  { type: "bed", name: "싱글 침대", category: "bed", w: 100, d: 200, h: 45, color: "#c9b8a0" },
  { type: "bed", name: "슈퍼싱글 침대", category: "bed", w: 110, d: 200, h: 45, color: "#c9b8a0" },
  { type: "bed", name: "퀸 침대", category: "bed", w: 150, d: 200, h: 45, color: "#b9a588" },
  { type: "bed", name: "킹 침대", category: "bed", w: 165, d: 205, h: 45, color: "#a68f70" },
  { type: "nightstand", name: "협탁", category: "bed", w: 45, d: 40, h: 50, color: "#a68f70" },
  { type: "dresser", name: "서랍장", category: "bed", w: 100, d: 45, h: 80, color: "#d8cbb8" },
  { type: "vanity", name: "화장대", category: "bed", w: 80, d: 40, h: 75, color: "#e6ddd0" },

  { type: "sofa", name: "2인 소파", category: "living", w: 160, d: 85, h: 80, color: "#8c96a3" },
  { type: "sofa", name: "3인 소파", category: "living", w: 210, d: 90, h: 80, color: "#8c96a3" },
  { type: "sofa-l", name: "카우치 소파", category: "living", w: 250, d: 160, h: 80, color: "#9aa39a" },
  { type: "armchair", name: "1인 의자", category: "living", w: 80, d: 80, h: 80, color: "#b58a6b" },
  { type: "tv", name: "TV + 거실장", category: "living", w: 180, d: 40, h: 120, color: "#3a3a3c" },
  { type: "coffee-table", name: "거실 테이블", category: "living", w: 110, d: 60, h: 40, color: "#a68f70" },
  { type: "rug", name: "러그", category: "living", w: 200, d: 140, h: 1, color: "#d9cfc1" },

  { type: "table", name: "4인 식탁", category: "dining", w: 140, d: 80, h: 75, color: "#b39373" },
  { type: "table", name: "6인 식탁", category: "dining", w: 180, d: 90, h: 75, color: "#b39373" },
  { type: "chair", name: "의자", category: "dining", w: 45, d: 50, h: 85, color: "#7a6450" },
  { type: "fridge", name: "4도어 냉장고", category: "dining", w: 91, d: 92, h: 185, color: "#d6d9dc" },
  { type: "fridge", name: "김치냉장고", category: "dining", w: 70, d: 80, h: 90, color: "#d6d9dc" },
  { type: "washer", name: "세탁기", category: "dining", w: 70, d: 75, h: 100, color: "#eceef0" },
  { type: "washer", name: "건조기", category: "dining", w: 70, d: 75, h: 100, color: "#eceef0" },

  { type: "desk", name: "책상", category: "work", w: 120, d: 60, h: 73, color: "#d8cbb8" },
  { type: "office-chair", name: "사무용 의자", category: "work", w: 60, d: 60, h: 110, color: "#3a3a3c" },
  { type: "bookshelf", name: "책장", category: "work", w: 80, d: 30, h: 180, color: "#d8cbb8" },

  { type: "wardrobe", name: "옷장", category: "storage", w: 120, d: 60, h: 210, color: "#e6ddd0" },
  { type: "wardrobe", name: "붙박이장(3m)", category: "storage", w: 300, d: 60, h: 230, color: "#efe9df" },
  { type: "cabinet", name: "수납장", category: "storage", w: 80, d: 40, h: 90, color: "#e6ddd0" },

  { type: "plant", name: "화분", category: "etc", w: 40, d: 40, h: 110, color: "#5f8a5a" },
  { type: "lamp", name: "스탠드 조명", category: "etc", w: 35, d: 35, h: 160, color: "#efe6d6" },
  { type: "box", name: "상자(직접 입력)", category: "etc", w: 60, d: 60, h: 60, color: "#c8c2b8" },
];

export const COLOR_SWATCHES = [
  "#f2efe9",
  "#e6ddd0",
  "#d8cbb8",
  "#b39373",
  "#7a6450",
  "#8c96a3",
  "#5d6b7a",
  "#9aa39a",
  "#5f8a5a",
  "#b58a6b",
  "#c98a8a",
  "#3a3a3c",
];

/** 사용자가 입력할 수 있는 크기 범위 (cm) */
export const SIZE_LIMITS = { min: 1, max: 1000 };
