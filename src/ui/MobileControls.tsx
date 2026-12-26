import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUp, Sparkles, Zap } from 'lucide-react';
import {
  DEFAULT_JOYSTICK_DEAD_ZONE,
  DEFAULT_JOYSTICK_MAX_RADIUS,
  normalizeJoystickVector,
} from '../player/input';

interface MobileControlsProps {
  onMove: (x: number, y: number) => void;
  onSprintChange: (sprinting: boolean) => void;
  onJumpChange: (held: boolean, justPressed?: boolean) => void;
  onCastChange: (pressed: boolean) => void;
  onCameraDrag: (deltaX: number, deltaY: number) => void;
  onRequestPointerLock?: () => void;
  crosshairColor?: string;
}

function trySetPointerCapture(target: HTMLElement, pointerId: number): void {
  try {
    target.setPointerCapture(pointerId);
  } catch {
    // Some Android cancel races or synthetic pointer events cannot be captured;
    // independent pointerId tracking still handles movement safely.
  }
}

/**
 * Multi-touch mobile gameplay controls using independent pointer identifiers so the
 * left virtual joystick, camera touch region, Cast, Jump, and Sprint operate simultaneously
 * without one finger's release canceling another.
 *
 * Uses direct DOM transforms on the joystick thumb cap so 60Hz dragging never triggers
 * React component re-renders.
 */
export function MobileControls({
  onMove,
  onSprintChange,
  onJumpChange,
  onCastChange,
  onCameraDrag,
  onRequestPointerLock,
  crosshairColor = '#6ce5ec',
}: MobileControlsProps) {
  const joystickPointerIdRef = useRef<number | null>(null);
  const joystickOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const joystickThumbRef = useRef<HTMLDivElement | null>(null);
  const joystickBaseRef = useRef<HTMLDivElement | null>(null);

  const cameraPointerIdRef = useRef<number | null>(null);
  const cameraLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const cameraDragDistRef = useRef(0);

  const jumpPointerIdRef = useRef<number | null>(null);
  const sprintPointerIdRef = useRef<number | null>(null);
  const castPointerIdRef = useRef<number | null>(null);

  const [joystickActive, setJoystickActive] = useState(false);
  const [jumpPressed, setJumpPressed] = useState(false);
  const [sprintActive, setSprintActive] = useState(false);
  const [castPressed, setCastPressed] = useState(false);

  const updateThumbVisual = (offsetX: number, offsetY: number) => {
    const thumb = joystickThumbRef.current;
    if (thumb) {
      thumb.style.transform = `translate3d(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px, 0)`;
    }
  };

  // --- Left Virtual Joystick ---
  const handleJoystickDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (joystickPointerIdRef.current !== null) return;
    event.stopPropagation();
    joystickPointerIdRef.current = event.pointerId;
    trySetPointerCapture(event.currentTarget, event.pointerId);

    const baseRect = joystickBaseRef.current?.getBoundingClientRect();
    const centerX = baseRect ? baseRect.left + baseRect.width / 2 : event.clientX;
    const centerY = baseRect ? baseRect.top + baseRect.height / 2 : event.clientY;
    joystickOriginRef.current = { x: centerX, y: centerY };

    const rawDx = event.clientX - centerX;
    const rawDy = event.clientY - centerY;
    const norm = normalizeJoystickVector(
      rawDx,
      rawDy,
      DEFAULT_JOYSTICK_MAX_RADIUS,
      DEFAULT_JOYSTICK_DEAD_ZONE,
    );
    const dist = Math.hypot(rawDx, rawDy);
    const clampScale = dist > DEFAULT_JOYSTICK_MAX_RADIUS ? DEFAULT_JOYSTICK_MAX_RADIUS / dist : 1;
    updateThumbVisual(rawDx * clampScale, rawDy * clampScale);
    onMove(norm.x, norm.y);
    setJoystickActive(true);
  };

  const handleJoystickMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (joystickPointerIdRef.current !== event.pointerId) return;
    event.stopPropagation();
    const rawDx = event.clientX - joystickOriginRef.current.x;
    const rawDy = event.clientY - joystickOriginRef.current.y;
    const norm = normalizeJoystickVector(
      rawDx,
      rawDy,
      DEFAULT_JOYSTICK_MAX_RADIUS,
      DEFAULT_JOYSTICK_DEAD_ZONE,
    );

    const dist = Math.hypot(rawDx, rawDy);
    const clampScale = dist > DEFAULT_JOYSTICK_MAX_RADIUS ? DEFAULT_JOYSTICK_MAX_RADIUS / dist : 1;
    updateThumbVisual(rawDx * clampScale, rawDy * clampScale);
    onMove(norm.x, norm.y);
  };

  const releaseJoystick = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (joystickPointerIdRef.current !== event.pointerId) return;
    event.stopPropagation();
    joystickPointerIdRef.current = null;
    updateThumbVisual(0, 0);
    onMove(0, 0);
    setJoystickActive(false);
  };

  // --- Camera Touch / Mouse Drag Region (entire background beneath HUD buttons) ---
  const handleCameraDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (cameraPointerIdRef.current !== null) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    cameraPointerIdRef.current = event.pointerId;
    cameraLastRef.current = { x: event.clientX, y: event.clientY };
    cameraDragDistRef.current = 0;
    trySetPointerCapture(event.currentTarget, event.pointerId);
  };

  const handleCameraMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (cameraPointerIdRef.current !== event.pointerId) return;
    const dx = event.clientX - cameraLastRef.current.x;
    const dy = event.clientY - cameraLastRef.current.y;
    cameraDragDistRef.current += Math.hypot(dx, dy);
    cameraLastRef.current = { x: event.clientX, y: event.clientY };
    onCameraDrag(dx, dy);
  };

  const releaseCamera = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (cameraPointerIdRef.current !== event.pointerId) return;
    const wasTap = cameraDragDistRef.current < 5;
    cameraPointerIdRef.current = null;
    if (wasTap && event.pointerType === 'mouse' && event.type === 'pointerup') {
      onRequestPointerLock?.();
    }
  };

  // --- Cast Spell Button (holdable for charged/channeled spells) ---
  const handleCastDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.currentTarget.blur();
    if (castPointerIdRef.current !== null) return;
    castPointerIdRef.current = event.pointerId;
    trySetPointerCapture(event.currentTarget, event.pointerId);
    setCastPressed(true);
    onCastChange(true);
  };

  const releaseCast = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (castPointerIdRef.current !== event.pointerId) return;
    castPointerIdRef.current = null;
    setCastPressed(false);
    onCastChange(false);
  };

  // --- Jump Button ---
  const handleJumpDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.currentTarget.blur();
    if (jumpPointerIdRef.current !== null) return;
    jumpPointerIdRef.current = event.pointerId;
    trySetPointerCapture(event.currentTarget, event.pointerId);
    setJumpPressed(true);
    onJumpChange(true, true);
  };

  const releaseJump = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (jumpPointerIdRef.current !== event.pointerId) return;
    jumpPointerIdRef.current = null;
    setJumpPressed(false);
    onJumpChange(false, false);
  };

  // --- Sprint Hold Button ---
  const handleSprintDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.currentTarget.blur();
    if (sprintPointerIdRef.current !== null) return;
    sprintPointerIdRef.current = event.pointerId;
    trySetPointerCapture(event.currentTarget, event.pointerId);
    setSprintActive(true);
    onSprintChange(true);
  };

  const releaseSprint = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (sprintPointerIdRef.current !== event.pointerId) return;
    sprintPointerIdRef.current = null;
    setSprintActive(false);
    onSprintChange(false);
  };

  return (
    <div
      className="fixed inset-0 z-[5] pointer-events-none select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Camera rotation touch/drag surface covering the playfield */}
      <div
        data-testid="camera-touch-region"
        aria-label="Camera rotation area"
        onPointerDown={handleCameraDown}
        onPointerMove={handleCameraMove}
        onPointerUp={releaseCamera}
        onPointerCancel={releaseCamera}
        onLostPointerCapture={releaseCamera}
        className="fixed inset-0 pointer-events-auto"
        style={{ touchAction: 'none' }}
      />

      {/* Minimal First-Person Center Aiming Crosshair */}
      <div
        aria-hidden="true"
        data-testid="fp-crosshair"
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
      >
        <span
          className="absolute w-1 h-1 rounded-full shadow-[0_0_4px_rgba(0,0,0,0.95)]"
          style={{ backgroundColor: crosshairColor }}
        />
        <span className="absolute -top-3 w-[1.5px] h-1.5 bg-[#f7f2e8]/80 shadow-[0_0_2px_rgba(0,0,0,0.9)]" />
        <span className="absolute -bottom-3 w-[1.5px] h-1.5 bg-[#f7f2e8]/80 shadow-[0_0_2px_rgba(0,0,0,0.9)]" />
        <span className="absolute -left-3 h-[1.5px] w-1.5 bg-[#f7f2e8]/80 shadow-[0_0_2px_rgba(0,0,0,0.9)]" />
        <span className="absolute -right-3 h-[1.5px] w-1.5 bg-[#f7f2e8]/80 shadow-[0_0_2px_rgba(0,0,0,0.9)]" />
      </div>

      {/* Left-side ergonomic Virtual Joystick */}
      <div
        className="fixed left-0 bottom-0 safe-bottom safe-x pb-4 sm:pb-6 pl-4 sm:pl-6 pointer-events-none"
        style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
      >
        <div
          ref={joystickBaseRef}
          data-testid="virtual-joystick"
          role="application"
          aria-label="Movement joystick"
          onPointerDown={handleJoystickDown}
          onPointerMove={handleJoystickMove}
          onPointerUp={releaseJoystick}
          onPointerCancel={releaseJoystick}
          onLostPointerCapture={releaseJoystick}
          className={`pointer-events-auto relative w-[124px] h-[124px] rounded-full flex items-center justify-center border transition-colors ${
            joystickActive
              ? 'bg-[#162131]/52 border-[#6ce5ec]/70'
              : 'bg-[#162131]/36 border-[#c49a52]/45'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Subtle inner dead-zone ring */}
          <div
            aria-hidden="true"
            className="w-8 h-8 rounded-full border border-[#f4efe6]/20 pointer-events-none"
          />

          {/* Directional tick cues */}
          <div
            aria-hidden="true"
            className="absolute top-2 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#f4efe6]/35 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute bottom-2 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#f4efe6]/35 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-[#f4efe6]/35 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-[#f4efe6]/35 pointer-events-none"
          />

          {/* Movable thumb cap */}
          <div
            ref={joystickThumbRef}
            aria-hidden="true"
            className={`absolute w-14 h-14 rounded-full border-2 shadow-[0_4px_14px_rgba(8,12,20,0.45)] pointer-events-none transition-colors ${
              joystickActive
                ? 'bg-[#359ca3]/88 border-[#d9f8f8]'
                : 'bg-[#1d2d42]/85 border-[#c49a52]/80'
            }`}
            style={{ transform: 'translate3d(0px, 0px, 0)' }}
          />
        </div>
      </div>

      {/* Right-side thumb arc: Cast stacked cleanly above Run & Jump */}
      <div
        className="fixed right-0 bottom-0 safe-bottom safe-x flex flex-col items-end gap-2.5 pr-4 sm:pr-6 pointer-events-none"
        style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          tabIndex={-1}
          data-testid="cast-button"
          aria-label="Cast Spell"
          aria-pressed={castPressed}
          onPointerDown={handleCastDown}
          onPointerUp={releaseCast}
          onPointerCancel={releaseCast}
          onLostPointerCapture={releaseCast}
          className={`pointer-events-auto w-[62px] h-[62px] rounded-full flex flex-col items-center justify-center border-2 shadow-[0_6px_18px_rgba(8,12,20,0.5)] transition-colors cursor-pointer ${
            castPressed
              ? 'bg-[#48dce6] border-[#f2ffff] text-[#0c1622]'
              : 'bg-[#2a8698]/92 border-[#8ceef2]/85 text-[#f4fcff]'
          }`}
          style={{ touchAction: 'none' }}
        >
          <Sparkles className="w-6 h-6" />
          <span className="text-[10px] font-bold leading-none mt-0.5">Cast</span>
        </button>

        <div className="flex items-end gap-2.5 pointer-events-none">
          <button
            type="button"
            tabIndex={-1}
            data-testid="sprint-button"
            aria-label="Sprint"
            aria-pressed={sprintActive}
            onPointerDown={handleSprintDown}
            onPointerUp={releaseSprint}
            onPointerCancel={releaseSprint}
            onLostPointerCapture={releaseSprint}
            className={`pointer-events-auto w-13 h-13 rounded-full flex flex-col items-center justify-center border-2 shadow-[0_6px_16px_rgba(8,12,20,0.42)] transition-colors cursor-pointer ${
              sprintActive
                ? 'bg-[#359ca3] border-[#e2fbfb] text-[#0e1722]'
                : 'bg-[#182435]/82 border-[#c49a52]/55 text-[#f4efe6]'
            }`}
            style={{ touchAction: 'none' }}
          >
            <Zap className="w-4 h-4" />
            <span className="text-[9px] font-semibold leading-none mt-0.5">Run</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="jump-button"
            aria-label="Jump"
            onPointerDown={handleJumpDown}
            onPointerUp={releaseJump}
            onPointerCancel={releaseJump}
            onLostPointerCapture={releaseJump}
            className={`pointer-events-auto w-[62px] h-[62px] rounded-full flex flex-col items-center justify-center border-2 shadow-[0_6px_18px_rgba(8,12,20,0.48)] transition-colors cursor-pointer ${
              jumpPressed
                ? 'bg-[#d4ac64] border-[#fff5de] text-[#111924]'
                : 'bg-[#c49a52]/90 border-[#ecd5a4]/85 text-[#141d29]'
            }`}
            style={{ touchAction: 'none' }}
          >
            <ArrowUp className="w-5 h-5 stroke-[2.5]" />
            <span className="text-[10px] font-bold leading-none mt-0.5">Jump</span>
          </button>
        </div>
      </div>
    </div>
  );
}
