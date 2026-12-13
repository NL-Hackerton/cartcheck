import type { ItemVerdict } from '../rules/types';
import { verdictColor } from '../ui/colors';

/**
 * Draw the photo with numbered boxes. Used for the on-screen canvas and the
 * printed tag so both show the same picture. Box numbers are positions in
 * `verdicts` (1-based) unless `numbers` gives one label per verdict, so pass
 * exactly the list that is printed next to it.
 */
export function drawAnnotated(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  image: CanvasImageSource & { width: number; height: number },
  verdicts: ItemVerdict[],
  scale: number,
  highlight: string | null = null,
  numbers?: number[],
) {
  ctx.drawImage(image, 0, 0, image.width * scale, image.height * scale);
  const lw = Math.max(2, Math.round(3 * scale * (image.width / 900)));
  const font = Math.max(12, Math.round(15 * scale * (image.width / 900)));
  ctx.font = `600 ${font}px ui-sans-serif, system-ui, sans-serif`;
  verdicts.forEach((v, i) => {
    const { xmin, ymin, xmax, ymax } = v.detection.box;
    const x = xmin * scale;
    const y = ymin * scale;
    const w = (xmax - xmin) * scale;
    const h = (ymax - ymin) * scale;
    const color = verdictColor(v);
    const accepted = v.rule.verdict === 'accept';
    // Accepted items are drawn lighter so the items that need action stand out.
    const base = accepted ? 0.55 : 1;
    ctx.globalAlpha = highlight && highlight !== v.detection.id ? base * 0.35 : base;
    ctx.lineWidth = accepted ? Math.max(1, lw * 0.6) : lw;
    ctx.strokeStyle = color;
    if (v.needsReview) ctx.setLineDash([lw * 3, lw * 2]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    const label = `${numbers?.[i] ?? i + 1}`;
    const tw = ctx.measureText(label).width + font * 0.6;
    ctx.fillStyle = color;
    ctx.fillRect(x, Math.max(0, y - font * 1.3), tw, font * 1.3);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + font * 0.3, Math.max(font, y - font * 0.3));
    ctx.globalAlpha = 1;
  });
}
