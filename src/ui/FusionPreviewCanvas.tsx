import { useEffect, useRef } from 'react';
import { getElementDefinition } from '../magic/ElementSystem';
import type { FusionPreviewModel } from '../spell-fusion/types';

interface FusionPreviewCanvasProps {
  preview: FusionPreviewModel | null;
}

/**
 * Live Canvas 2D preview driven directly by the actual FusionResultBuilder output.
 * Visualizes dual-element colors, primary delivery, and secondary fusion mechanics
 * (impact elemental zone, impact beam, or conductive chain lightning arcs).
 */
export function FusionPreviewCanvas({ preview }: FusionPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startMs = performance.now();

    const render = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(220, Math.round(canvas.clientWidth || 280));
      const cssH = Math.max(150, Math.round(canvas.clientHeight || 168));
      if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
        canvas.width = cssW * dpr;
        canvas.height = cssH * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background slate arena card
      const bg = ctx.createLinearGradient(0, 0, 0, cssH);
      bg.addColorStop(0, '#0f1722');
      bg.addColorStop(1, '#1a2738');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      // Subtle horizon grid
      ctx.strokeStyle = 'rgba(196, 154, 82, 0.14)';
      ctx.lineWidth = 1;
      const horizonY = cssH * 0.72;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(cssW, horizonY);
      ctx.stroke();

      if (!preview) {
        ctx.fillStyle = 'rgba(200, 209, 220, 0.72)';
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Select two compatible spells to preview fusion', cssW / 2, cssH / 2);
        ctx.restore();
        return;
      }

      const tSec = Math.max(0, (now - startMs) / 1000);
      const cycle = tSec % 2.4;
      const primaryPal = getElementDefinition(preview.visual.primaryElement).palette;
      const secondaryPal = getElementDefinition(preview.visual.secondaryElement).palette;
      const pHex = primaryPal.uiAccent;
      const sHex = secondaryPal.uiAccent;

      const casterX = 32;
      const casterY = horizonY - 26;
      const targetX = cssW - 58;
      const targetY = horizonY - 26;
      const sb = preview.secondaryBehavior;

      // Ground marker targets (primary + extra target for chain preview)
      ctx.fillStyle = '#243449';
      ctx.strokeStyle = '#c49a52';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(targetX, targetY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const chainTargetX = cssW - 22;
      const chainTargetY = horizonY - 58;
      if (sb?.kind === 'chain_lightning') {
        ctx.beginPath();
        ctx.arc(chainTargetX, chainTargetY, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Caster glyph node
      ctx.fillStyle = '#1e2f44';
      ctx.strokeStyle = pHex;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(casterX, casterY, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Primary delivery animation
      const delivery = preview.deliveryType;
      const travelPhase = Math.min(1, cycle / 1.05);
      const impactPhase = cycle >= 1.05 ? Math.min(1, (cycle - 1.05) / 1.25) : 0;

      if (delivery === 'beam') {
        const beamAlpha = Math.max(0.25, 1 - Math.abs(cycle - 0.8) / 1.3);
        ctx.save();
        ctx.globalAlpha = beamAlpha * 0.45;
        ctx.strokeStyle = sHex;
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(casterX + 10, casterY);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();

        ctx.globalAlpha = beamAlpha;
        ctx.strokeStyle = pHex;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(casterX + 10, casterY);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(casterX + 10, casterY);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
        ctx.restore();
      } else if (delivery === 'aoe' || delivery === 'self') {
        const center = delivery === 'self' ? casterX : cssW * 0.5;
        const rad = 16 + (cycle / 2.4) * 58;
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, 1 - cycle / 2.4);
        ctx.strokeStyle = pHex;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(center, horizonY - 6, rad, Math.PI, 0);
        ctx.stroke();

        ctx.strokeStyle = sHex;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(center, horizonY - 6, rad * 0.72, Math.PI, 0);
        ctx.stroke();
        ctx.restore();
      } else if (delivery === 'targeted') {
        const pulse = Math.sin(tSec * 5) * 0.1 + 0.9;
        ctx.save();
        ctx.strokeStyle = sHex;
        ctx.fillStyle = `${pHex}2a`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(targetX, horizonY + 2, 28 * pulse, 9 * pulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (cycle < 1.2) {
          const dropY = horizonY - 12 - (1 - cycle / 1.2) * 44;
          ctx.fillStyle = pHex;
          ctx.beginPath();
          ctx.moveTo(targetX - 8, horizonY);
          ctx.lineTo(targetX, dropY);
          ctx.lineTo(targetX + 8, horizonY);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else {
        // Projectile (default)
        const px = casterX + 10 + (targetX - casterX - 10) * travelPhase;
        const arcLift = preview.spell.behavior.traits.includes('homing')
          ? Math.sin(travelPhase * Math.PI) * -28
          : Math.sin(travelPhase * Math.PI) * -8;
        const py = casterY + arcLift;

        // Dual-element trail
        for (let i = 1; i <= 6; i++) {
          const back = Math.max(0, travelPhase - i * 0.055);
          const bx = casterX + 10 + (targetX - casterX - 10) * back;
          const by =
            casterY +
            (preview.spell.behavior.traits.includes('homing')
              ? Math.sin(back * Math.PI) * -28
              : Math.sin(back * Math.PI) * -8);
          ctx.save();
          ctx.globalAlpha = (1 - i / 7) * (cycle < 1.15 ? 0.65 : 0.15);
          ctx.fillStyle = i % 2 === 0 ? sHex : pHex;
          ctx.beginPath();
          ctx.arc(bx, by, 7 - i * 0.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (cycle < 1.12) {
          // Outer secondary aura
          ctx.fillStyle = `${sHex}66`;
          ctx.beginPath();
          ctx.arc(px, py, 13, 0, Math.PI * 2);
          ctx.fill();
          // Primary core
          ctx.fillStyle = pHex;
          ctx.beginPath();
          ctx.arc(px, py, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Secondary fusion trigger visuals
      if (sb && (delivery === 'beam' || impactPhase > 0)) {
        const alpha = delivery === 'beam' ? 0.75 : Math.max(0, 1 - impactPhase * 0.75);
        ctx.save();
        ctx.globalAlpha = alpha;
        if (sb.kind === 'impact_area') {
          const r = 18 + impactPhase * 28;
          ctx.fillStyle = `${getElementDefinition(sb.element).palette.uiAccent}30`;
          ctx.strokeStyle = getElementDefinition(sb.element).palette.uiAccent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(targetX, horizonY + 2, r, r * 0.34, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Rising steam / embers / frost motes
          for (let i = 0; i < 4; i++) {
            const mx = targetX + Math.sin(tSec * 2 + i * 1.7) * (r * 0.55);
            const my = horizonY - ((tSec * 26 + i * 14) % 38);
            ctx.fillStyle = i % 2 === 0 ? sHex : pHex;
            ctx.beginPath();
            ctx.arc(mx, my, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (sb.kind === 'chain_lightning') {
          ctx.strokeStyle = getElementDefinition(sb.element).palette.uiAccent;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(targetX, targetY);
          ctx.lineTo((targetX + chainTargetX) * 0.5 - 6, (targetY + chainTargetY) * 0.5 + Math.sin(tSec * 30) * 5);
          ctx.lineTo(chainTargetX, chainTargetY);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else if (sb.kind === 'impact_beam') {
          ctx.strokeStyle = sHex;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(targetX, targetY);
          ctx.lineTo(cssW - 6, targetY - 12);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Labels
      ctx.fillStyle = '#e7edf5';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(preview.interactionLabel.toUpperCase(), 10, 16);

      ctx.fillStyle = '#b4c2d4';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(
        sb ? sb.kind.replace(/_/g, ' ').toUpperCase() : delivery.toUpperCase(),
        cssW - 10,
        16,
      );

      ctx.fillStyle = '#c8d1dc';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        `${preview.composition.map((c) => `${getElementDefinition(c.element).displayName} ${Math.round(c.weight * 100)}%`).join(' · ')}`,
        10,
        cssH - 10,
      );

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [preview]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="fusion-preview-canvas"
      className="w-full h-[160px] rounded-md border border-[#c49a52]/40 block"
      aria-label={preview ? `Live fusion preview of ${preview.spell.name}` : 'Fusion preview canvas'}
    />
  );
}
