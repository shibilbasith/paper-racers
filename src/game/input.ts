/** Keyboard + touch input, merged into one CarInput. */
import type { CarInput } from '../shared/physics';

export class Input {
  private keys = new Set<string>();
  private touch = { left: false, right: false, gas: false, brake: false, drift: false };
  enabled = true;
  onReset: () => void = () => {};
  onChatFocus: () => void = () => {};
  readonly state: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false };

  constructor() {
    addEventListener('keydown', (e) => {
      if (isTyping(e.target)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        this.onChatFocus();
        return;
      }
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      if (k === 'KeyR' && !e.repeat && this.enabled) this.onReset();
      this.keys.add(k);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** Wire an on-screen button to a touch control. */
  bindTouch(el: HTMLElement, control: keyof Input['touch'] | 'reset') {
    const on = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('pressed');
      if (control === 'reset') this.onReset();
      else this.touch[control] = true;
    };
    const off = (e: PointerEvent) => {
      e.preventDefault();
      el.classList.remove('pressed');
      if (control !== 'reset') this.touch[control] = false;
    };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  read(): CarInput {
    const k = this.keys, t = this.touch, s = this.state;
    if (!this.enabled) {
      s.throttle = s.brake = s.steer = 0;
      s.drift = false;
      return s;
    }
    const up = k.has('KeyW') || k.has('ArrowUp') || t.gas;
    const down = k.has('KeyS') || k.has('ArrowDown') || t.brake;
    const left = k.has('KeyA') || k.has('ArrowLeft') || t.left;
    const right = k.has('KeyD') || k.has('ArrowRight') || t.right;
    s.throttle = up ? 1 : 0;
    s.brake = down ? 1 : 0;
    s.steer = (right ? 1 : 0) - (left ? 1 : 0);
    s.drift = k.has('Space') || k.has('ShiftLeft') || t.drift;
    return s;
  }

  get anyDriveKey() {
    return this.state.throttle > 0 || this.state.brake > 0 || this.state.steer !== 0;
  }
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
