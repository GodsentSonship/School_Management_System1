import type { BoardStroke, ClassroomSlide } from '../../types/edugap';

export const BOARD_WIDTH = 1200;
export const BOARD_HEIGHT = 675;

export function drawBoardStroke(ctx: CanvasRenderingContext2D, stroke: BoardStroke): void {
  if (!stroke.points || stroke.points.length === 0) return;
  ctx.save();

  if (stroke.tool === 'eraser') {
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = Math.max(8, stroke.size * 2.5);
  } else if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = stroke.color || '#facc15';
    ctx.fillStyle = stroke.color || '#facc15';
    ctx.lineWidth = Math.max(10, stroke.size * 3);
  } else {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = stroke.color || '#0f172a';
    ctx.fillStyle = stroke.color || '#0f172a';
    ctx.lineWidth = Math.max(1.5, stroke.size);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'text' && stroke.text) {
    const pt = stroke.points[0];
    const fontSize = Math.max(18, Math.min(44, stroke.size * 5));
    ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    ctx.fillStyle = stroke.color || '#0f172a';
    ctx.fillText(stroke.text, pt.x, pt.y);
    ctx.restore();
    return;
  }

  if (stroke.tool === 'line' && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    ctx.strokeRect(
      Math.min(start.x, end.x),
      Math.min(start.y, end.y),
      Math.abs(end.x - start.x),
      Math.abs(end.y - start.y)
    );
    ctx.restore();
    return;
  }

  if (stroke.tool === 'circle' && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    const cx = Math.min(start.x, end.x) + rx;
    const cy = Math.min(start.y, end.y) + ry;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Freehand pen / highlighter / eraser
  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (let i = 1; i < stroke.points.length - 1; i++) {
    const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
    const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
    ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
  }
  const last = stroke.points[stroke.points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export function resolveSlideBoardDimensions(
  slide: ClassroomSlide | undefined,
  loadedImage?: HTMLImageElement | null
): { width: number; height: number } {
  let naturalW = 0;
  let naturalH = 0;
  if (loadedImage && loadedImage.complete && loadedImage.naturalWidth > 0 && loadedImage.naturalHeight > 0) {
    naturalW = loadedImage.naturalWidth;
    naturalH = loadedImage.naturalHeight;
  } else if (slide?.width && slide?.height && slide.width > 0 && slide.height > 0) {
    naturalW = slide.width;
    naturalH = slide.height;
  }
  if (naturalW > 0 && naturalH > 0) {
    const computedHeight = Math.round((BOARD_WIDTH * naturalH) / naturalW);
    return {
      width: BOARD_WIDTH,
      height: Math.min(2000, Math.max(420, computedHeight)),
    };
  }
  return { width: BOARD_WIDTH, height: BOARD_HEIGHT };
}

export function renderBoardBackdropAndSlide(
  ctx: CanvasRenderingContext2D,
  slide: ClassroomSlide | undefined,
  loadedImage?: HTMLImageElement | null,
  showGrid = true,
  boardWidth = BOARD_WIDTH,
  boardHeight = BOARD_HEIGHT
): void {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, boardWidth, boardHeight);

  if (loadedImage && loadedImage.complete && loadedImage.naturalWidth > 0) {
    const scale = Math.min(
      boardWidth / loadedImage.naturalWidth,
      boardHeight / loadedImage.naturalHeight
    );
    const drawW = loadedImage.naturalWidth * scale;
    const drawH = loadedImage.naturalHeight * scale;
    const dx = (boardWidth - drawW) / 2;
    const dy = (boardHeight - drawH) / 2;
    ctx.drawImage(loadedImage, dx, dy, drawW, drawH);
    ctx.restore();
    return;
  }

  // Subtle classroom dot/line grid when no background slide photo is present
  if (showGrid) {
    ctx.fillStyle = '#e2e8f0';
    for (let x = 40; x < boardWidth; x += 40) {
      for (let y = 40; y < boardHeight; y += 40) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Render structured slide title + body text cleanly on board if provided
  if (slide?.title || slide?.bodyText) {
    ctx.fillStyle = '#0b3a75';
    ctx.fillRect(0, 0, boardWidth, 76);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 28px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillText((slide.title || 'Lesson Slide').slice(0, 68), 44, 48);

    if (slide.bodyText) {
      ctx.fillStyle = '#1e293b';
      ctx.font = '500 22px "DM Sans", Inter, system-ui, sans-serif';
      const lines = wrapTextLines(ctx, slide.bodyText, boardWidth - 96);
      let y = 128;
      for (const line of lines.slice(0, 22)) {
        ctx.fillText(line, 48, y);
        y += 36;
      }
    }
  }

  ctx.restore();
}
