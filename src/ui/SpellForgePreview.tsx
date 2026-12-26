import { useEffect, useRef } from 'react';
import { getElementDefinition } from '../magic/ElementSystem';
import type { SpellDefinition } from '../magic/types';

interface SpellForgePreviewProps {
  spell: SpellDefinition;
}

/**
 * Lightweight, zero-WebGL real-time Canvas 2D preview driven directly by the
 * live SpellDefinition so the player can inspect element palette, trajectory,
 * gravity arc, homing curve, bouncing/piercing/orbiting/returning behaviors,
 * beam range/width, AoE/self/targeted radius, and stacked effects before testing
 * in the first-person 3D arena.
 */
export function SpellForgePreview({ spell }: SpellForgePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spellRef = useRef<SpellDefinition>(spell);
  spellRef.current = spell;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startMs = performance.now();

    const draw = (nowMs: number) => {
      const s = spellRef.current;
      const elem = getElementDefinition(s.element);
      const primary = elem.palette.uiAccent;
      const secondary = '#' + elem.palette.secondaryHex.toString(16).padStart(6, '0');
      const tSec = Math.max(0, (nowMs - startMs) / 1000);

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(120, Math.round(rect.width));
      const height = Math.max(120, Math.round(rect.height));
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Arena backdrop gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0f1824');
      bg.addColorStop(0.68, '#152232');
      bg.addColorStop(1, '#101925');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(196, 154, 82, 0.12)';
      ctx.lineWidth = 1;
      const gridStep = 28;
      for (let gx = 0; gx < width; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      const groundY = height * 0.74;
      ctx.strokeStyle = 'rgba(196, 154, 82, 0.35)';
      ctx.beginPath();
      ctx.moveTo(12, groundY);
      ctx.lineTo(width - 12, groundY);
      ctx.stroke();

      // Caster glyph (left side for directional spells, center for self/aoe)
      const isCentered =
        s.delivery.type === 'self' ||
        s.delivery.type === 'aoe' ||
        s.behavior.traits.includes('orbiting');
      const casterX = isCentered ? width * 0.5 : width * 0.16;
      const casterY = groundY - 22;

      // Target silhouette (right side)
      const targetX = width * 0.82;
      const targetY = groundY - 24;
      if (!isCentered || s.delivery.type === 'aoe') {
        const tx = isCentered ? width * 0.8 : targetX;
        ctx.fillStyle = 'rgba(224, 93, 79, 0.18)';
        ctx.strokeStyle = 'rgba(224, 93, 79, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(tx, targetY - 12, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(tx - 8, targetY - 3, 16, 26, 4);
        ctx.fill();
        ctx.stroke();
      }

      // Caster aura / staff sigil
      ctx.fillStyle = 'rgba(108, 229, 236, 0.18)';
      ctx.strokeStyle = '#c49a52';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(casterX, casterY - 10, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(casterX - 7, casterY - 1, 14, 22, 4);
      ctx.fill();
      ctx.stroke();

      const traits = new Set(s.behavior.traits);
      const speedNorm = Math.max(0.5, Math.min(2.2, (s.delivery.speed || 12) / 14));
      const cycle = (tSec * 0.72 * speedNorm) % 1;

      if (s.delivery.type === 'projectile') {
        const startX = casterX + 16;
        const startY = casterY - 4;
        const endX = targetX - 6;
        const spanX = Math.max(40, endX - startX);

        if (traits.has('orbiting')) {
          const orbitR = Math.min(54, Math.max(26, (s.behavior.orbitRadius || 2.2) * 16));
          const angle = tSec * (s.behavior.orbitAngularSpeed || 3.2);
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.ellipse(casterX, casterY, orbitR, orbitR * 0.56, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          for (let k = 0; k < 2; k++) {
            const a = angle + k * Math.PI;
            const px = casterX + Math.cos(a) * orbitR;
            const py = casterY + Math.sin(a) * orbitR * 0.56;
            drawOrb(ctx, px, py, Math.max(6, Math.min(12, s.delivery.radius * 22)), primary, secondary);
          }
        } else {
          // Compute sample trajectory points
          const pts: { x: number; y: number }[] = [];
          const steps = 40;
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            let px = startX + u * spanX;
            let py = startY;
            if (traits.has('returning')) {
              const fold = u <= 0.5 ? u * 2 : (1 - u) * 2;
              px = startX + fold * spanX * 0.92;
              py = startY + (u <= 0.5 ? -10 : 12) * Math.sin(fold * Math.PI);
            } else if (traits.has('stationary')) {
              px = casterX + 54;
              py = startY - Math.sin(tSec * 2) * 4;
            } else if (traits.has('bouncing')) {
              const bouncePhase = u * 2.4;
              const bounceArc = Math.abs(Math.sin(bouncePhase * Math.PI));
              const maxH = (groundY - startY) * (s.behavior.bounceDamping || 0.72);
              py = groundY - 6 - bounceArc * Math.max(18, maxH * Math.pow(0.75, Math.floor(bouncePhase)));
            } else if (traits.has('homing')) {
              py = startY - Math.sin(u * Math.PI) * 32;
            } else if (s.behavior.useGravity) {
              const g = Math.max(0.05, s.behavior.gravityScale || 0.2);
              py = startY - u * (1 - u) * 60 + u * u * g * 120;
              py = Math.min(groundY - 5, py);
            }
            pts.push({ x: px, y: py });
          }

          ctx.strokeStyle = secondary + '99';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.setLineDash([]);

          const headIdx = Math.max(0, Math.min(pts.length - 1, Math.floor(cycle * pts.length)));
          const head = pts[headIdx];
          if (head) {
            const orbR = Math.max(6, Math.min(13, (s.delivery.radius || 0.35) * 20));
            drawOrb(ctx, head.x, head.y, orbR, primary, secondary);
          }

          if (traits.has('explosive') && cycle > 0.82) {
            const boom = (cycle - 0.82) / 0.18;
            const maxR = Math.min(48, Math.max(18, (s.behavior.explosionRadius || 2.8) * 10));
            ctx.strokeStyle = primary;
            ctx.lineWidth = 2.5 * (1 - boom);
            ctx.globalAlpha = 1 - boom;
            ctx.beginPath();
            ctx.arc(endX, targetY - 2, maxR * boom, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          if (traits.has('piercing')) {
            ctx.strokeStyle = primary + 'aa';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(endX + 4, startY);
            ctx.lineTo(Math.min(width - 10, endX + 28), startY);
            ctx.stroke();
          }
        }
      } else if (s.delivery.type === 'beam') {
        const startX = casterX + 16;
        const y = casterY - 6;
        const reach = Math.min(width - 28 - startX, Math.max(64, (s.delivery.range || 16) * 8));
        const endX = startX + reach;
        const beamH = Math.max(4, Math.min(18, (s.delivery.width || 0.4) * 18));
        const pulse = 0.72 + Math.sin(tSec * 16) * 0.28;

        ctx.save();
        ctx.shadowColor = primary;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = primary;
        ctx.globalAlpha = 0.45 * pulse;
        ctx.lineWidth = beamH * 1.9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();

        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, beamH * 0.48);
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
        ctx.restore();
      } else if (s.delivery.type === 'aoe') {
        const maxR = Math.min(width * 0.42, Math.max(32, (s.delivery.radius || 4) * 14));
        const r1 = maxR * cycle;
        const r2 = maxR * ((cycle + 0.5) % 1);
        [r1, r2].forEach((r, idx) => {
          const alpha = 1 - (idx === 0 ? cycle : (cycle + 0.5) % 1);
          ctx.strokeStyle = idx === 0 ? primary : secondary;
          ctx.globalAlpha = Math.max(0.1, alpha);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(casterX, groundY - 4, r, r * 0.34, 0, 0, Math.PI * 2);
          ctx.stroke();
        });
        ctx.globalAlpha = 1;
      } else if (s.delivery.type === 'self') {
        const pulse = 0.8 + Math.sin(tSec * 4) * 0.2;
        const auraR = 26 + pulse * 10;
        ctx.fillStyle = primary + '26';
        ctx.strokeStyle = primary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(casterX, casterY - 2, auraR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = secondary;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(casterX, groundY - 2, 34 * pulse, 10 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.delivery.type === 'targeted') {
        const tx = width * 0.68;
        const rad = Math.min(48, Math.max(20, (s.delivery.radius || 2.8) * 11));
        ctx.strokeStyle = primary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(tx, groundY - 2, rad, rad * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();

        const spikeH = 12 + Math.sin(cycle * Math.PI) * 56;
        const grad = ctx.createLinearGradient(tx, groundY, tx, groundY - spikeH);
        grad.addColorStop(0, primary);
        grad.addColorStop(1, secondary + 'dd');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(tx - 14, groundY - 2);
        ctx.lineTo(tx, groundY - spikeH);
        ctx.lineTo(tx + 14, groundY - 2);
        ctx.closePath();
        ctx.fill();
      }

      // Corner HUD tag inside preview
      ctx.fillStyle = '#f4efe6';
      ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        `${elem.displayName.toUpperCase()} · ${s.casting.type.toUpperCase()} · ${s.delivery.type.toUpperCase()}`,
        10,
        17,
      );

      // Effect chips along bottom left
      const effectText =
        s.effects.length > 0
          ? s.effects
              .slice(0, 3)
              .map((fx) => fx.type.replace('_', ' '))
              .join(' · ')
          : 'No effects configured';
      ctx.fillStyle = '#c8d1dc';
      ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(effectText, 10, height - 10);

      ctx.restore();
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="forge-preview-canvas"
      className="w-full h-[156px] sm:h-[172px] rounded-md border border-[#c49a52]/40 block"
      aria-label="Live spell behavior preview"
    />
  );
}

function drawOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  primary: string,
  secondary: string,
) {
  const glow = ctx.createRadialGradient(x, y, 1, x, y, radius * 2.1);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(0.35, primary);
  glow.addColorStop(1, secondary + '00');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff9ee';
  ctx.beginPath();
  ctx.arc(x, y, Math.max(2.5, radius * 0.45), 0, Math.PI * 2);
  ctx.fill();
}
