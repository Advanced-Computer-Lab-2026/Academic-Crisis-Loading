import { useEffect, useRef } from 'react';
import './binary-background.css';

/*
  Animated 0/1 background for the sign-in page (denser + livelier version).
  - Dense grid of digits; every row drifts sideways, alternating direction.
  - Digits pulse, flip between 0 and 1, and randomly flash bright.
  - Strongest on the left, fading to nothing on the right.
  - Colour comes from --md-primary, so it follows light / dark theme.
  - Honors prefers-reduced-motion (one static frame).
*/
const CELL_W = 30;      // smaller = more digits
const CELL_H = 34;
const TAU = Math.PI * 2;
const FLASH_CHANCE = 0.0012; // per digit, per frame

export default function BinaryBackground() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, span = 0, cells = [], rowSpeeds = [];
    let color = getComputedStyle(document.documentElement).getPropertyValue('--violet-600').trim(), maxAlpha = 0.6, raf = 0, last = 0;

    const readTheme = () => {
      const root = document.documentElement;
      color = getComputedStyle(root).getPropertyValue('--md-primary').trim();
      maxAlpha = root.dataset.theme === 'dark' ? 0.55 : 0.5;
    };

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cols = Math.ceil(width / CELL_W) + 2;
      const rows = Math.ceil(height / CELL_H) + 1;
      span = cols * CELL_W;
      cells = [];
      rowSpeeds = [];
      for (let r = 0; r < rows; r++) {
        // each row drifts at its own speed, alternating direction
        rowSpeeds.push((r % 2 ? -1 : 1) * (3 + Math.random() * 9));
        for (let c = 0; c < cols; c++) {
          if (Math.random() < 0.01) continue;
          cells.push({
            row: r,
            baseX: c * CELL_W + Math.random() * 10,
            y: r * CELL_H + CELL_H * 0.75 + Math.random() * 4,
            size: 14 + Math.random() * 20,
            ch: Math.random() < 0.5 ? '0' : '1',
            phase: Math.random() * TAU,
            speed: 0.3 + Math.random() * 0.7, // pulse speed (rad/s)
            cycle: 0,
            flash: 0,
          });
        }
      }
    };

    const draw = (time, dt) => {
      const t = time / 1000;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      ctx.textBaseline = 'alphabetic';
      for (const cell of cells) {
        // horizontal drift with wrap-around
        let x = (cell.baseX + t * rowSpeeds[cell.row]) % span;
        if (x < 0) x += span;
        x -= CELL_W;
        // strong on the left, fading towards the right
        const fade = 0.1 + 0.9 * Math.pow(Math.max(0, 1 - x / width), 1.1);

        const theta = t * cell.speed + cell.phase;
        const cycle = Math.floor(theta / TAU);
        if (cycle !== cell.cycle) {
          cell.cycle = cycle;
          cell.ch = Math.random() < 0.5 ? '0' : '1';
        }
        if (!motion.matches) {
          if (cell.flash <= 0 && Math.random() < FLASH_CHANCE) {
            cell.flash = 1;
            cell.ch = Math.random() < 0.5 ? '0' : '1';
          }
          cell.flash = Math.max(0, cell.flash - dt * 0.7);
        }
        const pulse = 0.5 - 0.5 * Math.cos(theta);
        const a = Math.min(1, 0.4 + 0.6 * pulse + cell.flash * 0.5);
        ctx.globalAlpha = Math.min(1, fade * maxAlpha * a * (1 + cell.flash * 0.4));
        ctx.font = `${cell.flash > 0.3 ? 600 : 400} ${cell.size}px Inter, Roboto, sans-serif`;
        ctx.fillText(cell.ch, x, cell.y);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (time) => {
      const dt = Math.min(0.05, (time - last) / 1000 || 0.016);
      last = time;
      draw(time, dt);
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (motion.matches) draw(2000, 0);
      else raf = requestAnimationFrame(loop);
    };

    readTheme();
    build();
    start();

    const onResize = () => { build(); start(); };
    const onTheme = () => { readTheme(); if (motion.matches) draw(2000, 0); };
    window.addEventListener('resize', onResize);
    motion.addEventListener('change', start);
    const observer = new MutationObserver(onTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      motion.removeEventListener('change', start);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="binary-bg" aria-hidden="true" />;
}
