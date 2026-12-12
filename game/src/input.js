// Keyboard, mouse, touch and on-screen d-pad input.
// The module owns listeners; main.js polls `axis()` each frame.

const MOVE_KEYS = new Map([
  ['ArrowUp', [0, -1]],
  ['KeyW', [0, -1]],
  ['ArrowDown', [0, 1]],
  ['KeyS', [0, 1]],
  ['ArrowLeft', [-1, 0]],
  ['KeyA', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['KeyD', [1, 0]],
]);

export function createInput({ canvas, dpad, onTap, onAction, onFirstGesture } = {}) {
  const held = new Set();
  const dpadDir = { x: 0, y: 0 };
  let swipe = { x: 0, y: 0, until: 0 };
  let enabled = true;
  let gestureSeen = false;

  const noteGesture = () => {
    if (gestureSeen) return;
    gestureSeen = true;
    if (onFirstGesture) onFirstGesture();
  };

  const onKeyDown = (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    noteGesture();
    if (MOVE_KEYS.has(event.code)) {
      if (enabled) {
        event.preventDefault();
        held.add(event.code);
      }
      return;
    }
    if (event.repeat) return;
    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (onAction) onAction('pause');
    } else if (event.code === 'KeyR') {
      if (onAction) onAction('restart');
    } else if (event.code === 'KeyM') {
      if (onAction) onAction('mute');
    } else if (event.code === 'Enter' && onAction) {
      onAction('confirm');
    }
  };

  const onKeyUp = (event) => {
    held.delete(event.code);
  };

  const onBlur = () => {
    held.clear();
    dpadDir.x = 0;
    dpadDir.y = 0;
    swipe.until = 0;
  };

  const onVisibility = () => {
    if (document.hidden) onBlur();
  };

  // ---------------------------------------------------------------- pointer
  let press = null;

  const canvasPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    if (!enabled) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    noteGesture();
    press = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      t: performance.now(),
      touch: event.pointerType !== 'mouse',
      swiped: false,
    };
    if (event.pointerType === 'touch') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore browsers that refuse capture.
      }
    }
  };

  const onPointerMove = (event) => {
    if (!press || event.pointerId !== press.id) return;
    press.lastX = event.clientX;
    press.lastY = event.clientY;
    const dx = event.clientX - press.startX;
    const dy = event.clientY - press.startY;
    if (press.touch && !press.swiped && Math.hypot(dx, dy) > 26) {
      press.swiped = true;
      if (Math.abs(dx) > Math.abs(dy)) swipe = { x: Math.sign(dx), y: 0, until: performance.now() + 240 };
      else swipe = { x: 0, y: Math.sign(dy), until: performance.now() + 240 };
    }
  };

  const finishPress = (event, cancelled) => {
    if (!press || event.pointerId !== press.id) return;
    const p = press;
    press = null;
    const dx = p.lastX - p.startX;
    const dy = p.lastY - p.startY;
    const distance = Math.hypot(dx, dy);
    if (!cancelled && !p.swiped && distance < 10) {
      const pt = canvasPoint(event);
      if (onTap) onTap(pt.x, pt.y);
    }
    if (p.touch) {
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Already released.
      }
    }
  };

  const onPointerUp = (event) => finishPress(event, false);
  const onPointerCancel = (event) => finishPress(event, true);

  // Prevent the page from scrolling under a swipe, without eating button taps.
  const onTouchMove = (event) => {
    if (press && press.touch) event.preventDefault();
  };

  // ---------------------------------------------------------------- d-pad
  const dpadButtons = dpad ? Array.from(dpad.querySelectorAll('button[data-dir]')) : [];
  const clearDpad = () => {
    dpadDir.x = 0;
    dpadDir.y = 0;
  };

  for (const button of dpadButtons) {
    const dir = button.dataset.dir;
    const vec = dir === 'up' ? [0, -1] : dir === 'down' ? [0, 1] : dir === 'left' ? [-1, 0] : [1, 0];
    const down = (event) => {
      if (!enabled) return;
      event.preventDefault();
      noteGesture();
      dpadDir.x = vec[0];
      dpadDir.y = vec[1];
      button.classList.add('pressed');
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Ignore.
      }
    };
    const up = (event) => {
      event.preventDefault();
      button.classList.remove('pressed');
      clearDpad();
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', (event) => {
      if (button.classList.contains('pressed')) {
        button.classList.remove('pressed');
        clearDpad();
      }
      event.stopPropagation();
    });
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  if (canvas) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  return {
    axis() {
      if (!enabled) return { x: 0, y: 0 };
      let x = 0;
      let y = 0;
      for (const code of held) {
        const v = MOVE_KEYS.get(code);
        if (v) {
          x += v[0];
          y += v[1];
        }
      }
      x += dpadDir.x;
      y += dpadDir.y;
      if (swipe.until > performance.now()) {
        x += swipe.x;
        y += swipe.y;
      }
      const len = Math.hypot(x, y);
      if (len > 1) {
        x /= len;
        y /= len;
      }
      return { x, y };
    },
    isDown(code) {
      return held.has(code);
    },
    setEnabled(value) {
      enabled = !!value;
      if (!enabled) {
        held.clear();
        clearDpad();
        swipe.until = 0;
        press = null;
        for (const button of dpadButtons) button.classList.remove('pressed');
      }
    },
    clear() {
      held.clear();
      clearDpad();
      swipe.until = 0;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      if (canvas) {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerCancel);
        canvas.removeEventListener('touchmove', onTouchMove);
      }
    },
  };
}
