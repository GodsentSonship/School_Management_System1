import JSZip from 'jszip';
import { renderAsync as renderDocxAsync } from 'docx-preview';
import * as XLSX from 'xlsx';

export interface DocumentGeometryInfo {
  orientation: 'landscape' | 'portrait' | 'square';
  widthPx: number;
  heightPx: number;
  widthMm: number;
  heightMm: number;
  label: string;
}

export interface PptxTextRun {
  text: string;
  fontFamily?: string;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
}

export interface PptxParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  bullet?: string;
  spaceBeforePx: number;
  spaceAfterPx: number;
  runs: PptxTextRun[];
}

export interface PptxShapeElement {
  kind: 'shape';
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  fillColor?: string;
  borderColor?: string;
  borderWidthPx: number;
  borderRadiusPx: number;
  verticalAnchor: 'top' | 'middle' | 'bottom';
  padding: { left: number; top: number; right: number; bottom: number };
  paragraphs: PptxParagraph[];
}

export interface PptxImageElement {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  objectUrl: string;
}

export interface PptxTableCell {
  fillColor?: string;
  borderColor?: string;
  verticalAnchor: 'top' | 'middle' | 'bottom';
  colSpan?: number;
  rowSpan?: number;
  paragraphs: PptxParagraph[];
}

export interface PptxTableElement {
  kind: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  colWidthsPx: number[];
  rows: { heightPx: number; cells: PptxTableCell[] }[];
}

export type PptxElement = PptxShapeElement | PptxImageElement | PptxTableElement;

export interface ParsedPptxSlide {
  index: number;
  title: string;
  backgroundColor: string;
  backgroundImageUrl?: string;
  elements: PptxElement[];
}

export interface ParsedPptxPresentation {
  geometry: DocumentGeometryInfo;
  slides: ParsedPptxSlide[];
  dispose: () => void;
}

export interface SpreadsheetSheetData {
  name: string;
  orientation: 'landscape' | 'portrait';
  pageWidthPx: number;
  pageHeightPx: number;
  colWidthsPx: number[];
  rows: string[][];
  merges: { s: { r: number; c: number }; e: { r: number; c: number } }[];
}

export interface ParsedSpreadsheetDocument {
  geometry: DocumentGeometryInfo;
  sheets: SpreadsheetSheetData[];
}

export interface StructuredDocumentBlock {
  kind: 'heading' | 'paragraph' | 'table' | 'image';
  text?: string;
  level?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  rows?: string[][];
  imageUrl?: string;
}

export interface ParsedStructuredPage {
  index: number;
  title?: string;
  geometry: DocumentGeometryInfo;
  blocks: StructuredDocumentBlock[];
}

export interface ParsedStructuredDocument {
  geometry: DocumentGeometryInfo;
  pages: ParsedStructuredPage[];
  notice?: string;
  dispose: () => void;
}

const EMU_PER_PX = 9525; // 914400 EMU / 96 CSS px
const EMU_PER_MM = 36000;

export function describeDocumentGeometry(
  widthPx: number,
  heightPx: number,
  explicitWidthMm?: number,
  explicitHeightMm?: number
): DocumentGeometryInfo {
  const safeW = Math.max(1, widthPx);
  const safeH = Math.max(1, heightPx);
  const widthMm = explicitWidthMm ? Math.round(explicitWidthMm) : Math.round((safeW / 96) * 25.4);
  const heightMm = explicitHeightMm ? Math.round(explicitHeightMm) : Math.round((safeH / 96) * 25.4);

  const ratio = safeW / safeH;
  const orientation: 'landscape' | 'portrait' | 'square' =
    Math.abs(ratio - 1) < 0.04 ? 'square' : ratio > 1 ? 'landscape' : 'portrait';

  const near = (a: number, b: number, tol = 10) => Math.abs(a - b) <= tol;
  let sizeName = '';
  if (near(widthMm, 297) && near(heightMm, 210)) sizeName = 'A4 Landscape';
  else if (near(widthMm, 210) && near(heightMm, 297)) sizeName = 'A4 Portrait';
  else if (near(widthMm, 420) && near(heightMm, 297)) sizeName = 'A3 Landscape';
  else if (near(widthMm, 297) && near(heightMm, 420)) sizeName = 'A3 Portrait';
  else if (near(widthMm, 279) && near(heightMm, 216)) sizeName = 'Letter Landscape';
  else if (near(widthMm, 216) && near(heightMm, 279)) sizeName = 'Letter Portrait';
  else if (Math.abs(ratio - 16 / 9) < 0.05) sizeName = '16:9 Widescreen';
  else if (Math.abs(ratio - 4 / 3) < 0.05) sizeName = '4:3 Slide';
  else if (Math.abs(ratio - 3 / 4) < 0.05) sizeName = '3:4 Portrait Slide';
  else if (Math.abs(ratio - 9 / 16) < 0.05) sizeName = '9:16 Vertical Slide';
  else if (Math.abs(ratio - 1.414) < 0.06) sizeName = 'A-Series Landscape';
  else if (Math.abs(ratio - 1 / 1.414) < 0.06) sizeName = 'A-Series Portrait';
  else sizeName = orientation === 'landscape' ? 'Landscape' : orientation === 'portrait' ? 'Portrait' : 'Square';

  return {
    orientation,
    widthPx: safeW,
    heightPx: safeH,
    widthMm,
    heightMm,
    label: `${sizeName} (${widthMm} × ${heightMm} mm)`,
  };
}

function childElements(parent: Element | null | undefined, localName?: string): Element[] {
  if (!parent) return [];
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const ch = parent.children[i];
    if (!localName || ch.localName === localName) out.push(ch);
  }
  return out;
}

function firstChild(parent: Element | null | undefined, localName: string): Element | undefined {
  if (!parent) return undefined;
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === localName) return parent.children[i];
  }
  return undefined;
}

function allDescendants(root: Element | Document | null | undefined, localName: string): Element[] {
  if (!root) return [];
  const all = root.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

function attrLocal(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  if (el.hasAttribute(name)) return el.getAttribute(name);
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    if (attr.localName === name || attr.name.endsWith(`:${name}`)) {
      return attr.value;
    }
  }
  return null;
}

function parseXml(xmlText: string): Document {
  return new DOMParser().parseFromString(xmlText, 'application/xml');
}

export async function inspectDocxGeometry(blob: Blob): Promise<DocumentGeometryInfo> {
  try {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docFile = zip.file('word/document.xml');
    if (docFile) {
      const xml = parseXml(await docFile.async('string'));
      const pgSzList = allDescendants(xml, 'pgSz');
      const pgSz = pgSzList[0];
      if (pgSz) {
        const rawW = Number(attrLocal(pgSz, 'w') || 11906); // twips (1/1440 inch)
        const rawH = Number(attrLocal(pgSz, 'h') || 16838);
        const orient = attrLocal(pgSz, 'orient');
        let wTwips = rawW > 0 ? rawW : 11906;
        let hTwips = rawH > 0 ? rawH : 16838;
        if (orient === 'landscape' && hTwips > wTwips) {
          const tmp = wTwips;
          wTwips = hTwips;
          hTwips = tmp;
        }
        const widthMm = (wTwips / 1440) * 25.4;
        const heightMm = (hTwips / 1440) * 25.4;
        const widthPx = (wTwips / 1440) * 96;
        const heightPx = (hTwips / 1440) * 96;
        return describeDocumentGeometry(widthPx, heightPx, widthMm, heightMm);
      }
    }
  } catch {
    // Fall back cleanly to default A4 Portrait
  }
  return describeDocumentGeometry(794, 1123, 210, 297);
}

export async function renderDocxToContainer(
  blob: Blob,
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement
): Promise<{
  geometry: DocumentGeometryInfo;
  naturalWidth: number;
  naturalHeight: number;
}> {
  bodyContainer.innerHTML = '';
  styleContainer.innerHTML = '';

  const geometry = await inspectDocxGeometry(blob);

  await renderDocxAsync(blob, bodyContainer, styleContainer, {
    inWrapper: true,
    hideWrapperOnPrint: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,
    breakPages: true,
    debug: false,
    experimental: false,
    className: 'edugap-docx',
    trimXmlDeclaration: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    ignoreLastRenderedPageBreak: false,
    useBase64URL: true,
    renderChanges: false,
    renderComments: false,
    renderAltChunks: true,
  });

  // Ensure wrapper background stays clean & sections preserve exact width without CSS clamping
  const wrapper = bodyContainer.querySelector('.edugap-docx-wrapper') as HTMLElement | null;
  if (wrapper) {
    wrapper.style.background = 'transparent';
    wrapper.style.padding = '12px';
    wrapper.style.display = 'inline-flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = 'center';
    wrapper.style.gap = '16px';
  }

  const sections = Array.from(bodyContainer.querySelectorAll('section.edugap-docx')) as HTMLElement[];
  sections.forEach((sec) => {
    sec.style.marginBottom = '0';
    sec.style.boxShadow = '0 4px 18px rgba(15, 23, 42, 0.14)';
    sec.style.backgroundColor = '#ffffff';
    sec.style.color = '#0f172a';
  });

  // Allow DOM layout to settle one frame before measuring exact paper width/height
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const measuredW =
    wrapper?.scrollWidth ||
    sections[0]?.offsetWidth ||
    Math.round(geometry.widthPx + 24);
  const measuredH =
    wrapper?.scrollHeight ||
    bodyContainer.scrollHeight ||
    Math.round(geometry.heightPx + 24);

  return {
    geometry,
    naturalWidth: Math.max(200, measuredW),
    naturalHeight: Math.max(200, measuredH),
  };
}

function applyLumTransform(hex: string, lumMod?: number, lumOff?: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `#${clean}`;
  let r = parseInt(clean.slice(0, 2), 16) / 255;
  let g = parseInt(clean.slice(2, 4), 16) / 255;
  let b = parseInt(clean.slice(4, 6), 16) / 255;

  const mod = lumMod !== undefined ? lumMod / 100000 : 1;
  const off = lumOff !== undefined ? lumOff / 100000 : 0;

  r = Math.min(1, Math.max(0, r * mod + off));
  g = Math.min(1, Math.max(0, g * mod + off));
  b = Math.min(1, Math.max(0, b * mod + off));

  const toHex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const DEFAULT_PPTX_THEME: Record<string, string> = {
  dk1: '#0f172a',
  tx1: '#0f172a',
  lt1: '#ffffff',
  bg1: '#ffffff',
  dk2: '#1e293b',
  tx2: '#334155',
  lt2: '#f1f5f9',
  bg2: '#f8fafc',
  accent1: '#2563eb',
  accent2: '#ea580c',
  accent3: '#64748b',
  accent4: '#eab308',
  accent5: '#0ea5e9',
  accent6: '#16a34a',
  hlink: '#2563eb',
  folHlink: '#7c3aed',
};

function resolveColorNode(
  fillParent: Element | null | undefined,
  themeMap: Record<string, string>
): string | undefined {
  if (!fillParent) return undefined;
  const srgb = firstChild(fillParent, 'srgbClr');
  if (srgb) {
    const val = attrLocal(srgb, 'val');
    if (val) {
      const lm = firstChild(srgb, 'lumMod');
      const lo = firstChild(srgb, 'lumOff');
      return applyLumTransform(
        `#${val}`,
        lm ? Number(attrLocal(lm, 'val')) : undefined,
        lo ? Number(attrLocal(lo, 'val')) : undefined
      );
    }
  }
  const scheme = firstChild(fillParent, 'schemeClr');
  if (scheme) {
    const key = attrLocal(scheme, 'val') || 'dk1';
    const base = themeMap[key] || DEFAULT_PPTX_THEME[key] || '#0f172a';
    const lm = firstChild(scheme, 'lumMod');
    const lo = firstChild(scheme, 'lumOff');
    return applyLumTransform(
      base,
      lm ? Number(attrLocal(lm, 'val')) : undefined,
      lo ? Number(attrLocal(lo, 'val')) : undefined
    );
  }
  const prst = firstChild(fillParent, 'prstClr');
  if (prst) {
    const val = attrLocal(prst, 'val');
    if (val === 'white') return '#ffffff';
    if (val === 'black') return '#000000';
  }
  return undefined;
}

function resolveZipPath(baseFile: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseFile.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

async function readRelsMap(zip: JSZip, ownerPath: string): Promise<Record<string, string>> {
  const idx = ownerPath.lastIndexOf('/');
  const dir = idx >= 0 ? ownerPath.slice(0, idx) : '';
  const name = idx >= 0 ? ownerPath.slice(idx + 1) : ownerPath;
  const relsPath = dir ? `${dir}/_rels/${name}.rels` : `_rels/${name}.rels`;
  const file = zip.file(relsPath);
  const map: Record<string, string> = {};
  if (!file) return map;
  const doc = parseXml(await file.async('string'));
  for (const rel of allDescendants(doc, 'Relationship')) {
    const id = attrLocal(rel, 'Id');
    const target = attrLocal(rel, 'Target');
    if (id && target) {
      map[id] = resolveZipPath(ownerPath, target);
    }
  }
  return map;
}

function parseParagraphsFromTxBody(
  txBody: Element | undefined,
  themeMap: Record<string, string>,
  defaultFontSizePt = 18,
  defaultColor = '#0f172a'
): PptxParagraph[] {
  if (!txBody) return [];
  const pList = childElements(txBody, 'p');
  const out: PptxParagraph[] = [];

  for (const p of pList) {
    const pPr = firstChild(p, 'pPr');
    const algnRaw = attrLocal(pPr, 'algn');
    const align: PptxParagraph['align'] =
      algnRaw === 'ctr'
        ? 'center'
        : algnRaw === 'r'
          ? 'right'
          : algnRaw === 'just'
            ? 'justify'
            : 'left';

    const buNone = firstChild(pPr, 'buNone');
    const buChar = firstChild(pPr, 'buChar');
    const buAuto = firstChild(pPr, 'buAutoNum');
    const bullet = buNone
      ? undefined
      : buChar
        ? attrLocal(buChar, 'char') || '•'
        : buAuto
          ? '•'
          : undefined;

    const runs: PptxTextRun[] = [];
    for (const ch of childElements(p)) {
      if (ch.localName === 'r' || ch.localName === 'fld') {
        const rPr = firstChild(ch, 'rPr');
        const tEl = firstChild(ch, 't');
        const text = tEl?.textContent || '';
        if (!text) continue;
        const szRaw = attrLocal(rPr, 'sz');
        const fontSizePt = szRaw ? Number(szRaw) / 100 : defaultFontSizePt;
        const fontSizePx = Math.max(8, (fontSizePt * 96) / 72);
        const bold = attrLocal(rPr, 'b') === '1' || attrLocal(rPr, 'b') === 'true';
        const italic = attrLocal(rPr, 'i') === '1' || attrLocal(rPr, 'i') === 'true';
        const uVal = attrLocal(rPr, 'u');
        const underline = Boolean(uVal && uVal !== 'none');
        const solidFill = firstChild(rPr, 'solidFill');
        const color = resolveColorNode(solidFill, themeMap) || defaultColor;
        const latin = firstChild(rPr, 'latin');
        const fontFamily = attrLocal(latin, 'typeface') || undefined;
        runs.push({ text, fontFamily, fontSizePx, bold, italic, underline, color });
      } else if (ch.localName === 'br') {
        runs.push({
          text: '\n',
          fontSizePx: (defaultFontSizePt * 96) / 72,
          bold: false,
          italic: false,
          underline: false,
          color: defaultColor,
        });
      }
    }

    if (runs.length > 0 || out.length > 0) {
      out.push({
        align,
        bullet,
        spaceBeforePx: 2,
        spaceAfterPx: 4,
        runs,
      });
    }
  }
  return out;
}

function readXfrmBox(
  xfrm: Element | undefined,
  offsetX = 0,
  offsetY = 0
): { x: number; y: number; w: number; h: number; rotDeg: number } | null {
  if (!xfrm) return null;
  const off = firstChild(xfrm, 'off');
  const ext = firstChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = offsetX + Number(attrLocal(off, 'x') || 0) / EMU_PER_PX;
  const y = offsetY + Number(attrLocal(off, 'y') || 0) / EMU_PER_PX;
  const w = Number(attrLocal(ext, 'cx') || 0) / EMU_PER_PX;
  const h = Number(attrLocal(ext, 'cy') || 0) / EMU_PER_PX;
  const rotRaw = attrLocal(xfrm, 'rot');
  const rotDeg = rotRaw ? Number(rotRaw) / 60000 : 0;
  return { x, y, w: Math.max(1, w), h: Math.max(1, h), rotDeg };
}

function getImageMimeFromName(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function parsePptxPresentation(blob: Blob): Promise<ParsedPptxPresentation> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const objectUrls: string[] = [];
  const mediaUrlCache = new Map<string, string>();

  const getMediaUrl = async (zipPath: string): Promise<string | undefined> => {
    const clean = zipPath.replace(/^\/+/, '');
    if (mediaUrlCache.has(clean)) return mediaUrlCache.get(clean);
    const f = zip.file(clean);
    if (!f) return undefined;
    const rawBlob = await f.async('blob');
    const url = URL.createObjectURL(new Blob([rawBlob], { type: getImageMimeFromName(clean) }));
    objectUrls.push(url);
    mediaUrlCache.set(clean, url);
    return url;
  };

  // Theme colors
  const themeMap: Record<string, string> = { ...DEFAULT_PPTX_THEME };
  const themeFile = zip.file('ppt/theme/theme1.xml');
  if (themeFile) {
    try {
      const themeXml = parseXml(await themeFile.async('string'));
      const clrScheme = allDescendants(themeXml, 'clrScheme')[0];
      if (clrScheme) {
        for (const ch of childElements(clrScheme)) {
          const srgb = firstChild(ch, 'srgbClr');
          const sys = firstChild(ch, 'sysClr');
          const hex = attrLocal(srgb, 'val') || attrLocal(sys, 'lastClr');
          if (hex && hex.length === 6) {
            themeMap[ch.localName] = `#${hex}`;
          }
        }
        themeMap.tx1 = themeMap.dk1;
        themeMap.bg1 = themeMap.lt1;
        themeMap.tx2 = themeMap.dk2;
        themeMap.bg2 = themeMap.lt2;
      }
    } catch {
      // keep defaults
    }
  }

  // Slide size & ordered slide list
  let cxEmu = 12192000;
  let cyEmu = 6858000;
  let slidePaths: string[] = [];

  const presFile = zip.file('ppt/presentation.xml');
  const presRels = await readRelsMap(zip, 'ppt/presentation.xml');
  if (presFile) {
    const presXml = parseXml(await presFile.async('string'));
    const sldSz = allDescendants(presXml, 'sldSz')[0];
    if (sldSz) {
      const cx = Number(attrLocal(sldSz, 'cx') || 0);
      const cy = Number(attrLocal(sldSz, 'cy') || 0);
      if (cx > 0 && cy > 0) {
        cxEmu = cx;
        cyEmu = cy;
      }
    }
    const sldIds = allDescendants(presXml, 'sldId');
    for (const sid of sldIds) {
      const rId = attrLocal(sid, 'id') || attrLocal(sid, 'r:id');
      // Look for r:id explicitly
      let relTarget = '';
      for (let i = 0; i < sid.attributes.length; i++) {
        const a = sid.attributes[i];
        if (a.localName === 'id' && a.namespaceURI?.includes('relationships')) {
          relTarget = presRels[a.value] || '';
        }
      }
      if (!relTarget && rId && presRels[rId]) relTarget = presRels[rId];
      if (relTarget) slidePaths.push(relTarget);
    }
  }

  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)/i)?.[1] || 0);
        return na - nb;
      });
  }

  const widthPx = cxEmu / EMU_PER_PX;
  const heightPx = cyEmu / EMU_PER_PX;
  const widthMm = cxEmu / EMU_PER_MM;
  const heightMm = cyEmu / EMU_PER_MM;
  const geometry = describeDocumentGeometry(widthPx, heightPx, widthMm, heightMm);

  const slides: ParsedPptxSlide[] = [];

  const processSpTree = async (
    tree: Element,
    rels: Record<string, string>,
    outElements: PptxElement[],
    offsetX = 0,
    offsetY = 0
  ) => {
    for (const node of childElements(tree)) {
      if (node.localName === 'grpSp') {
        const grpSpPr = firstChild(node, 'grpSpPr');
        const grpXfrm = firstChild(grpSpPr, 'xfrm');
        const off = firstChild(grpXfrm, 'off');
        const chOff = firstChild(grpXfrm, 'chOff');
        const gx = offsetX + (Number(attrLocal(off, 'x') || 0) - Number(attrLocal(chOff, 'x') || 0)) / EMU_PER_PX;
        const gy = offsetY + (Number(attrLocal(off, 'y') || 0) - Number(attrLocal(chOff, 'y') || 0)) / EMU_PER_PX;
        await processSpTree(node, rels, outElements, gx, gy);
        continue;
      }

      if (node.localName === 'pic') {
        const spPr = firstChild(node, 'spPr');
        const box = readXfrmBox(firstChild(spPr, 'xfrm'), offsetX, offsetY);
        const blip = allDescendants(node, 'blip')[0];
        const embedId = blip ? attrLocal(blip, 'embed') : null;
        if (box && embedId && rels[embedId]) {
          const url = await getMediaUrl(rels[embedId]);
          if (url) {
            outElements.push({
              kind: 'image',
              ...box,
              objectUrl: url,
            });
          }
        }
        continue;
      }

      if (node.localName === 'sp') {
        const spPr = firstChild(node, 'spPr');
        const box = readXfrmBox(firstChild(spPr, 'xfrm'), offsetX, offsetY);
        if (!box) continue;

        const solidFill = firstChild(spPr, 'solidFill');
        const gradFill = firstChild(spPr, 'gradFill');
        let fillColor = resolveColorNode(solidFill, themeMap);
        if (!fillColor && gradFill) {
          const gs = allDescendants(gradFill, 'gs')[0];
          fillColor = resolveColorNode(gs, themeMap);
        }

        const ln = firstChild(spPr, 'ln');
        const lnFill = firstChild(ln, 'solidFill');
        const borderColor = resolveColorNode(lnFill, themeMap);
        const borderWidthPx = ln && borderColor ? Math.max(1, Number(attrLocal(ln, 'w') || 12700) / EMU_PER_PX) : 0;

        const prstGeom = firstChild(spPr, 'prstGeom');
        const geomName = attrLocal(prstGeom, 'prst');
        const borderRadiusPx =
          geomName === 'ellipse'
            ? Math.min(box.w, box.h) / 2
            : geomName === 'roundRect'
              ? Math.min(18, Math.min(box.w, box.h) * 0.12)
              : 0;

        const nvSpPr = firstChild(node, 'nvSpPr');
        const ph = allDescendants(nvSpPr, 'ph')[0];
        const phType = attrLocal(ph, 'type') || '';
        const isTitle = phType === 'title' || phType === 'ctrTitle';
        const defaultPt = isTitle ? 32 : 18;

        const txBody = firstChild(node, 'txBody');
        const bodyPr = firstChild(txBody, 'bodyPr');
        const anchorAttr = attrLocal(bodyPr, 'anchor');
        const verticalAnchor: PptxShapeElement['verticalAnchor'] =
          anchorAttr === 'ctr' ? 'middle' : anchorAttr === 'b' ? 'bottom' : 'top';
        const lIns = Number(attrLocal(bodyPr, 'lIns') || 91440) / EMU_PER_PX;
        const tIns = Number(attrLocal(bodyPr, 'tIns') || 45720) / EMU_PER_PX;
        const rIns = Number(attrLocal(bodyPr, 'rIns') || 91440) / EMU_PER_PX;
        const bIns = Number(attrLocal(bodyPr, 'bIns') || 45720) / EMU_PER_PX;

        const paragraphs = parseParagraphsFromTxBody(txBody, themeMap, defaultPt, '#0f172a');
        if (fillColor || borderColor || paragraphs.some((p) => p.runs.length > 0)) {
          outElements.push({
            kind: 'shape',
            ...box,
            fillColor,
            borderColor,
            borderWidthPx,
            borderRadiusPx,
            verticalAnchor,
            padding: { left: lIns, top: tIns, right: rIns, bottom: bIns },
            paragraphs,
          });
        }
        continue;
      }

      if (node.localName === 'graphicFrame') {
        const box = readXfrmBox(firstChild(node, 'xfrm'), offsetX, offsetY);
        const tbl = allDescendants(node, 'tbl')[0];
        if (!box || !tbl) continue;

        const tblGrid = firstChild(tbl, 'tblGrid');
        const rawCols = childElements(tblGrid, 'gridCol').map(
          (gc) => Number(attrLocal(gc, 'w') || 914400) / EMU_PER_PX
        );
        const totalGridW = rawCols.reduce((a, b) => a + b, 0) || box.w;
        const colWidthsPx = rawCols.map((cw) => (cw / totalGridW) * box.w);

        const trList = childElements(tbl, 'tr');
        const rows = trList.map((tr) => {
          const heightPx = Math.max(24, Number(attrLocal(tr, 'h') || 365760) / EMU_PER_PX);
          const cells: PptxTableCell[] = childElements(tr, 'tc').map((tc) => {
            const tcPr = firstChild(tc, 'tcPr');
            const fillColor = resolveColorNode(firstChild(tcPr, 'solidFill'), themeMap);
            const anchorAttr = attrLocal(tcPr, 'anchor');
            const verticalAnchor: PptxTableCell['verticalAnchor'] =
              anchorAttr === 'ctr' ? 'middle' : anchorAttr === 'b' ? 'bottom' : 'top';
            const gridSpan = Number(attrLocal(tc, 'gridSpan') || 1);
            const rowSpan = Number(attrLocal(tc, 'rowSpan') || 1);
            const txBody = firstChild(tc, 'txBody');
            return {
              fillColor,
              borderColor: '#cbd5e1',
              verticalAnchor,
              ...(gridSpan > 1 ? { colSpan: gridSpan } : {}),
              ...(rowSpan > 1 ? { rowSpan } : {}),
              paragraphs: parseParagraphsFromTxBody(txBody, themeMap, 13, '#0f172a'),
            };
          });
          return { heightPx, cells };
        });

        outElements.push({
          kind: 'table',
          ...box,
          colWidthsPx: colWidthsPx.length > 0 ? colWidthsPx : [box.w],
          rows,
        });
      }
    }
  };

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const sFile = zip.file(slidePath);
    if (!sFile) continue;

    const sXml = parseXml(await sFile.async('string'));
    const sRels = await readRelsMap(zip, slidePath);

    let backgroundColor = '#ffffff';
    let backgroundImageUrl: string | undefined;

    const bg = allDescendants(sXml, 'bg')[0];
    if (bg) {
      const bgPr = firstChild(bg, 'bgPr');
      const solid = firstChild(bgPr, 'solidFill');
      const grad = firstChild(bgPr, 'gradFill');
      const blipFill = firstChild(bgPr, 'blipFill');
      backgroundColor =
        resolveColorNode(solid, themeMap) ||
        resolveColorNode(allDescendants(grad, 'gs')[0], themeMap) ||
        '#ffffff';
      const blip = firstChild(blipFill, 'blip');
      const embedId = attrLocal(blip, 'embed');
      if (embedId && sRels[embedId]) {
        backgroundImageUrl = await getMediaUrl(sRels[embedId]);
      }
    }

    const elements: PptxElement[] = [];
    const spTree = allDescendants(sXml, 'spTree')[0];
    if (spTree) {
      await processSpTree(spTree, sRels, elements);
    }

    // Derive readable slide title
    let title = `Slide ${i + 1}`;
    for (const el of elements) {
      if (el.kind === 'shape') {
        const txt = el.paragraphs
          .flatMap((p) => p.runs.map((r) => r.text))
          .join(' ')
          .trim();
        if (txt) {
          title = txt.slice(0, 72);
          break;
        }
      }
    }

    slides.push({
      index: i,
      title,
      backgroundColor,
      backgroundImageUrl,
      elements,
    });
  }

  return {
    geometry,
    slides,
    dispose: () => {
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCanvasParagraphs(
  ctx: CanvasRenderingContext2D,
  paragraphs: PptxParagraph[],
  box: { x: number; y: number; w: number; h: number },
  padding: { left: number; top: number; right: number; bottom: number },
  verticalAnchor: 'top' | 'middle' | 'bottom'
) {
  const maxW = Math.max(20, box.w - padding.left - padding.right);
  interface RenderedLine {
    align: PptxParagraph['align'];
    segments: { text: string; font: string; color: string; width: number; underline: boolean; fontSizePx: number }[];
    lineHeight: number;
    totalWidth: number;
  }

  const lines: RenderedLine[] = [];

  for (const para of paragraphs) {
    const prefixRuns: PptxTextRun[] = para.bullet
      ? [
          {
            text: `${para.bullet} `,
            fontSizePx: para.runs[0]?.fontSizePx || 18,
            bold: false,
            italic: false,
            underline: false,
            color: para.runs[0]?.color || '#0f172a',
          },
          ...para.runs,
        ]
      : para.runs;

    let currentSegments: RenderedLine['segments'] = [];
    let currentW = 0;
    let maxFontPx = 16;

    const flushLine = () => {
      if (currentSegments.length > 0) {
        lines.push({
          align: para.align,
          segments: currentSegments,
          lineHeight: maxFontPx * 1.28,
          totalWidth: currentW,
        });
      }
      currentSegments = [];
      currentW = 0;
    };

    for (const run of prefixRuns) {
      if (run.text === '\n') {
        flushLine();
        continue;
      }
      const family = run.fontFamily ? `"${run.fontFamily}", Inter, sans-serif` : 'Inter, system-ui, sans-serif';
      const font = `${run.italic ? 'italic ' : ''}${run.bold ? '700 ' : '400 '}${run.fontSizePx}px ${family}`;
      ctx.font = font;
      maxFontPx = Math.max(maxFontPx, run.fontSizePx);

      const tokens = run.text.split(/(\s+)/);
      for (const tok of tokens) {
        if (!tok) continue;
        const w = ctx.measureText(tok).width;
        if (currentW + w > maxW && currentSegments.length > 0 && tok.trim()) {
          flushLine();
        }
        if (currentSegments.length === 0 && !tok.trim()) continue;
        currentSegments.push({
          text: tok,
          font,
          color: run.color,
          width: w,
          underline: run.underline,
          fontSizePx: run.fontSizePx,
        });
        currentW += w;
      }
    }
    flushLine();
  }

  const totalTextHeight = lines.reduce((sum, l) => sum + l.lineHeight, 0);
  const availH = box.h - padding.top - padding.bottom;
  let cursorY =
    verticalAnchor === 'middle'
      ? box.y + padding.top + Math.max(0, (availH - totalTextHeight) / 2)
      : verticalAnchor === 'bottom'
        ? box.y + padding.top + Math.max(0, availH - totalTextHeight)
        : box.y + padding.top;

  for (const line of lines) {
    if (cursorY > box.y + box.h) break;
    let cursorX = box.x + padding.left;
    if (line.align === 'center') {
      cursorX = box.x + padding.left + Math.max(0, (maxW - line.totalWidth) / 2);
    } else if (line.align === 'right') {
      cursorX = box.x + box.w - padding.right - line.totalWidth;
    }

    const baselineY = cursorY + line.lineHeight * 0.78;
    for (const seg of line.segments) {
      ctx.font = seg.font;
      ctx.fillStyle = seg.color;
      ctx.fillText(seg.text, cursorX, baselineY);
      if (seg.underline && seg.text.trim()) {
        ctx.fillRect(cursorX, baselineY + 2, seg.width, Math.max(1, seg.fontSizePx * 0.06));
      }
      cursorX += seg.width;
    }
    cursorY += line.lineHeight;
  }
}

export async function convertPptxToSlideImageFiles(params: {
  blob: Blob;
  baseTitle: string;
  maxSlides?: number;
}): Promise<{ files: File[]; width: number; height: number; geometry: DocumentGeometryInfo }> {
  const { blob, baseTitle, maxSlides = 30 } = params;
  const parsed = await parsePptxPresentation(blob);
  const { geometry, slides } = parsed;
  const files: File[] = [];

  const targetScale = Math.min(2.0, 1440 / Math.max(geometry.widthPx, geometry.heightPx));
  const outW = Math.max(320, Math.round(geometry.widthPx * targetScale));
  const outH = Math.max(320, Math.round(geometry.heightPx * targetScale));

  try {
    const count = Math.min(slides.length, maxSlides);
    for (let i = 0; i < count; i++) {
      const slide = slides[i];
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.save();
      ctx.scale(targetScale, targetScale);

      ctx.fillStyle = slide.backgroundColor || '#ffffff';
      ctx.fillRect(0, 0, geometry.widthPx, geometry.heightPx);

      if (slide.backgroundImageUrl) {
        const bgImg = await loadImg(slide.backgroundImageUrl);
        if (bgImg) {
          ctx.drawImage(bgImg, 0, 0, geometry.widthPx, geometry.heightPx);
        }
      }

      for (const el of slide.elements) {
        if (el.kind === 'image') {
          const img = await loadImg(el.objectUrl);
          if (img) {
            ctx.save();
            if (el.rotDeg) {
              ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
              ctx.rotate((el.rotDeg * Math.PI) / 180);
              ctx.drawImage(img, -el.w / 2, -el.h / 2, el.w, el.h);
            } else {
              ctx.drawImage(img, el.x, el.y, el.w, el.h);
            }
            ctx.restore();
          }
          continue;
        }

        if (el.kind === 'shape') {
          ctx.save();
          if (el.rotDeg) {
            ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
            ctx.rotate((el.rotDeg * Math.PI) / 180);
            ctx.translate(-(el.x + el.w / 2), -(el.y + el.h / 2));
          }
          if (el.fillColor) {
            ctx.fillStyle = el.fillColor;
            ctx.fillRect(el.x, el.y, el.w, el.h);
          }
          if (el.borderColor && el.borderWidthPx > 0) {
            ctx.strokeStyle = el.borderColor;
            ctx.lineWidth = el.borderWidthPx;
            ctx.strokeRect(el.x, el.y, el.w, el.h);
          }
          if (el.paragraphs.length > 0) {
            drawCanvasParagraphs(ctx, el.paragraphs, el, el.padding, el.verticalAnchor);
          }
          ctx.restore();
          continue;
        }

        if (el.kind === 'table') {
          let rowY = el.y;
          for (const row of el.rows) {
            let colX = el.x;
            for (let c = 0; c < el.colWidthsPx.length; c++) {
              const colW = el.colWidthsPx[c] || 80;
              const cell = row.cells[c];
              ctx.save();
              ctx.fillStyle = cell?.fillColor || '#ffffff';
              ctx.fillRect(colX, rowY, colW, row.heightPx);
              ctx.strokeStyle = cell?.borderColor || '#cbd5e1';
              ctx.lineWidth = 1;
              ctx.strokeRect(colX, rowY, colW, row.heightPx);
              if (cell?.paragraphs?.length) {
                drawCanvasParagraphs(
                  ctx,
                  cell.paragraphs,
                  { x: colX, y: rowY, w: colW, h: row.heightPx },
                  { left: 6, top: 4, right: 6, bottom: 4 },
                  cell.verticalAnchor
                );
              }
              ctx.restore();
              colX += colW;
            }
            rowY += row.heightPx;
          }
        }
      }

      ctx.restore();

      const jpegBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (jpegBlob) {
        const cleanSlug = baseTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'slide';
        files.push(
          new File([jpegBlob], `${cleanSlug}_slide_${i + 1}.jpg`, {
            type: 'image/jpeg',
          })
        );
      }
    }
  } finally {
    parsed.dispose();
  }

  return { files, width: outW, height: outH, geometry };
}

export async function parseSpreadsheetDocument(blob: Blob): Promise<ParsedSpreadsheetDocument> {
  const ab = await blob.arrayBuffer();
  const wb = XLSX.read(ab, { type: 'array' });

  const sheets: SpreadsheetSheetData[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, {
      header: 1,
      defval: '',
      raw: false,
    }).slice(0, 200);

    const maxCols = Math.max(1, ...rows.map((r) => r.length));
    const colsMeta = (ws['!cols'] || []) as { wpx?: number; wch?: number }[];
    const colWidthsPx: number[] = [];
    for (let c = 0; c < maxCols; c++) {
      const meta = colsMeta[c];
      let w = meta?.wpx || (meta?.wch ? meta.wch * 8.2 : 0);
      if (!w || w <= 0) {
        const maxLen = Math.min(
          34,
          Math.max(8, ...rows.slice(0, 40).map((r) => String(r[c] || '').length))
        );
        w = Math.max(84, Math.min(280, maxLen * 8.2 + 20));
      }
      colWidthsPx.push(Math.round(w));
    }

    const totalTableW = colWidthsPx.reduce((a, b) => a + b, 0);
    const pageSetup = (ws as unknown as { '!pageSetup'?: { orientation?: string } })['!pageSetup'];
    const isLandscape =
      pageSetup?.orientation === 'landscape' ||
      (pageSetup?.orientation !== 'portrait' && (maxCols >= 5 || totalTableW > 700));

    const pageWidthPx = isLandscape ? Math.max(1123, totalTableW + 64) : Math.max(794, totalTableW + 64);
    const pageHeightPx = isLandscape ? 794 : 1123;
    const merges = ((ws['!merges'] || []) as { s: { r: number; c: number }; e: { r: number; c: number } }[]);

    return {
      name,
      orientation: isLandscape ? 'landscape' : 'portrait',
      pageWidthPx,
      pageHeightPx,
      colWidthsPx,
      rows,
      merges,
    };
  });

  const first = sheets[0];
  const geometry = first
    ? describeDocumentGeometry(
        first.pageWidthPx,
        first.pageHeightPx,
        first.orientation === 'landscape' ? 297 : 210,
        first.orientation === 'landscape' ? 210 : 297
      )
    : describeDocumentGeometry(1123, 794, 297, 210);

  return { geometry, sheets };
}

function parseCssLengthToPx(raw: string | null | undefined, fallbackPx: number): number {
  if (!raw) return fallbackPx;
  const m = raw.trim().match(/^([\d.]+)\s*(cm|mm|in|pt|px)?$/i);
  if (!m) return fallbackPx;
  const val = Number(m[1]);
  const unit = (m[2] || 'cm').toLowerCase();
  if (!Number.isFinite(val) || val <= 0) return fallbackPx;
  if (unit === 'cm') return (val / 2.54) * 96;
  if (unit === 'mm') return (val / 25.4) * 96;
  if (unit === 'in') return val * 96;
  if (unit === 'pt') return (val / 72) * 96;
  return val;
}

export async function parseOdtOrOdpDocument(
  blob: Blob,
  ext: 'odt' | 'odp'
): Promise<ParsedStructuredDocument> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const objectUrls: string[] = [];
  let geometry =
    ext === 'odp'
      ? describeDocumentGeometry(1058, 794, 280, 210)
      : describeDocumentGeometry(794, 1123, 210, 297);

  const stylesFile = zip.file('styles.xml');
  if (stylesFile) {
    try {
      const stylesXml = parseXml(await stylesFile.async('string'));
      const plp = allDescendants(stylesXml, 'page-layout-properties')[0];
      if (plp) {
        let wPx = parseCssLengthToPx(attrLocal(plp, 'page-width'), geometry.widthPx);
        let hPx = parseCssLengthToPx(attrLocal(plp, 'page-height'), geometry.heightPx);
        const orient = attrLocal(plp, 'print-orientation');
        if (orient === 'landscape' && hPx > wPx) [wPx, hPx] = [hPx, wPx];
        if (orient === 'portrait' && wPx > hPx) [wPx, hPx] = [hPx, wPx];
        geometry = describeDocumentGeometry(wPx, hPx);
      }
    } catch {
      // use default
    }
  }

  const pages: ParsedStructuredPage[] = [];
  const contentFile = zip.file('content.xml');
  if (contentFile) {
    const contentXml = parseXml(await contentFile.async('string'));

    const readImageFromHref = async (href: string | null): Promise<string | undefined> => {
      if (!href) return undefined;
      const clean = href.replace(/^\.\//, '');
      const f = zip.file(clean);
      if (!f) return undefined;
      const rawBlob = await f.async('blob');
      const u = URL.createObjectURL(new Blob([rawBlob], { type: getImageMimeFromName(clean) }));
      objectUrls.push(u);
      return u;
    };

    if (ext === 'odp') {
      const drawPages = allDescendants(contentXml, 'page');
      for (let i = 0; i < drawPages.length; i++) {
        const dp = drawPages[i];
        const blocks: StructuredDocumentBlock[] = [];
        for (const p of allDescendants(dp, 'p')) {
          const txt = p.textContent?.trim();
          if (txt) blocks.push({ kind: 'paragraph', text: txt });
        }
        for (const img of allDescendants(dp, 'image')) {
          const url = await readImageFromHref(attrLocal(img, 'href'));
          if (url) blocks.push({ kind: 'image', imageUrl: url });
        }
        pages.push({
          index: i,
          title: attrLocal(dp, 'name') || `Slide ${i + 1}`,
          geometry,
          blocks,
        });
      }
    } else {
      const bodyText = allDescendants(contentXml, 'text')[0];
      const blocks: StructuredDocumentBlock[] = [];
      if (bodyText) {
        for (const node of childElements(bodyText)) {
          if (node.localName === 'h') {
            const txt = node.textContent?.trim();
            if (txt) {
              blocks.push({
                kind: 'heading',
                text: txt,
                level: Number(attrLocal(node, 'outline-level') || 2),
              });
            }
          } else if (node.localName === 'p') {
            for (const img of allDescendants(node, 'image')) {
              const url = await readImageFromHref(attrLocal(img, 'href'));
              if (url) blocks.push({ kind: 'image', imageUrl: url });
            }
            const txt = node.textContent?.trim();
            if (txt) blocks.push({ kind: 'paragraph', text: txt });
          } else if (node.localName === 'table') {
            const rows = childElements(node, 'table-row').map((tr) =>
              childElements(tr, 'table-cell').map((tc) => tc.textContent?.trim() || '')
            );
            if (rows.length > 0) blocks.push({ kind: 'table', rows });
          }
        }
      }
      pages.push({ index: 0, geometry, blocks });
    }
  }

  return {
    geometry,
    pages: pages.length > 0 ? pages : [{ index: 0, geometry, blocks: [] }],
    dispose: () => objectUrls.forEach((u) => URL.revokeObjectURL(u)),
  };
}

export async function parseRtfDocument(blob: Blob): Promise<ParsedStructuredDocument> {
  const raw = await blob.text();
  const pwMatch = raw.match(/\\paperw(\d+)/);
  const phMatch = raw.match(/\\paperh(\d+)/);
  const hasLandscape = /\\landscape\b/.test(raw);
  let wTwips = pwMatch ? Number(pwMatch[1]) : 11906;
  let hTwips = phMatch ? Number(phMatch[1]) : 16838;
  if (hasLandscape && hTwips > wTwips) [wTwips, hTwips] = [hTwips, wTwips];

  const geometry = describeDocumentGeometry(
    (wTwips / 1440) * 96,
    (hTwips / 1440) * 96,
    (wTwips / 1440) * 25.4,
    (hTwips / 1440) * 25.4
  );

  // Strip RTF header groups & control words cleanly
  const cleaned = raw
    .replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)(?:[^{}]|\{[^{}]*\})*\}/g, ' ')
    .replace(/\\par\b|\\line\b/g, '\n')
    .replace(/\\tab\b/g, '    ')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r/g, '');

  const paragraphs = cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return {
    geometry,
    pages: [
      {
        index: 0,
        geometry,
        blocks: paragraphs.map((text) => ({ kind: 'paragraph', text })),
      },
    ],
    dispose: () => {},
  };
}

export async function parseLegacyBinaryOfficePreview(
  blob: Blob,
  ext: 'doc' | 'ppt'
): Promise<ParsedStructuredDocument> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const geometry =
    ext === 'ppt'
      ? describeDocumentGeometry(1024, 768, 271, 203)
      : describeDocumentGeometry(794, 1123, 210, 297);

  // Extract printable ASCII & UTF-16LE segments from legacy binary CFB file cleanly
  const asciiMatches = new TextDecoder('latin1', { fatal: false })
    .decode(bytes)
    .match(/[A-Za-z0-9][A-Za-z0-9 ,.;:!?'"()\-/%$@#&+=*\n]{5,}/g);

  const lines = (asciiMatches || [])
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(
      (s) =>
        s.length >= 4 &&
        !/^(Root Entry|WordDocument|PowerPoint Document|Current User|DocumentSummaryInformation|SummaryInformation|Microsoft)/i.test(
          s
        )
    )
    .slice(0, 120);

  return {
    geometry,
    pages: [
      {
        index: 0,
        geometry,
        blocks:
          lines.length > 0
            ? lines.map((text) => ({ kind: 'paragraph', text }))
            : [
                {
                  kind: 'paragraph',
                  text: `Legacy binary .${ext} file loaded. Save or re-export as .${ext}x or .pdf for full original typography, images, and multi-page rendering.`,
                },
              ],
      },
    ],
    notice: `Legacy .${ext} binary format detected — displaying on ${geometry.label}. Save as .${ext}x or .pdf for exact embedded fonts and graphics.`,
    dispose: () => {},
  };
}
