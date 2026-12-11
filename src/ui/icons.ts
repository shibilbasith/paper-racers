/** Inline SVG icons (ink-drawn style). */
export const ICON = {
  flag: `<svg viewBox="0 0 30 22" aria-hidden="true"><path d="M3 21V2" stroke="#22324b" stroke-width="2.2" stroke-linecap="round"/><g transform="skewY(-6) translate(0 2)"><rect x="4" y="2" width="24" height="14" rx="1.5" fill="#fff" stroke="#22324b" stroke-width="1.6"/><path fill="#22324b" d="M4 2h6v4.7H4zM16 2h6v4.7h-6zM10 6.7h6v4.6h-6zM22 6.7h6v4.6h-6zM4 11.3h6V16H4zM16 11.3h6V16h-6z"/></g></svg>`,
  pin: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 15s5-4.6 5-8.6A5 5 0 0 0 3 6.4C3 10.4 8 15 8 15z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8" cy="6.5" r="1.8" fill="currentColor"/></svg>`,
  laps: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8A5.5 5.5 0 1 1 11 3.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M10 1.5l2.6 1.9-1.9 2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  mountain: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 14l5-8 3 4.5 2-3L15 14z" fill="currentColor"/></svg>`,
  sun: `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="3.4" fill="#f4b41a"/><g stroke="#f4b41a" stroke-width="1.6" stroke-linecap="round"><path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3 3l1.1 1.1M11.9 11.9L13 13M3 13l1.1-1.1M11.9 4.1L13 3"/></g></svg>`,
  send: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 9.6L17.4 3 12.8 17.5l-2.9-5.8z" fill="#fff"/><path d="M9.9 11.7L17.4 3" stroke="#3f86e0" stroke-width="1.4"/></svg>`,
  link: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.6 9.4a3 3 0 0 0 4.2 0l2.5-2.5a3 3 0 0 0-4.2-4.2L8 3.8M9.4 6.6a3 3 0 0 0-4.2 0L2.7 9.1a3 3 0 0 0 4.2 4.2L8 12.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  left: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  right: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  finish: `<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M3 21V2" stroke="#22324b" stroke-width="2" stroke-linecap="round"/><rect x="4" y="2" width="16" height="11" fill="#fff" stroke="#22324b" stroke-width="1.3"/><path fill="#22324b" d="M4 2h4v3.7H4zM12 2h4v3.7h-4zM8 5.7h4v3.6H8zM16 5.7h4v3.6h-4zM4 9.3h4V13H4zM12 9.3h4V13h-4z"/></svg>`,
};

/** Side-view toy car icon in a given colour. */
export function carIcon(color: string, stroke = '#22324b') {
  return `<svg viewBox="0 0 36 20" aria-hidden="true"><path d="M3 13.5c0-2.6 1.3-4 4-4.5l4-.6 4.2-4.2c.8-.8 1.9-1.2 3-1.2h5.1c1.2 0 2.3.5 3.1 1.4l3.2 3.8 2.3.6c1.6.4 2.6 1.8 2.6 3.4v1.3c0 .8-.6 1.4-1.4 1.4H4.4c-.8 0-1.4-.6-1.4-1.4z" fill="${color}" stroke="${stroke}" stroke-width="1.3"/><path d="M16.5 5.2l-3.2 3.3h8.2V4.4h-3.1c-.7 0-1.4.3-1.9.8zM23.3 4.4v4.1h6.3l-2.4-3c-.5-.7-1.3-1.1-2.2-1.1z" fill="#dff0ff" stroke="${stroke}" stroke-width="1"/><circle cx="10.5" cy="15.2" r="3" fill="#2a2d34" stroke="${stroke}" stroke-width="1"/><circle cx="27.5" cy="15.2" r="3" fill="#2a2d34" stroke="${stroke}" stroke-width="1"/><circle cx="10.5" cy="15.2" r="1.1" fill="#e6e8ec"/><circle cx="27.5" cy="15.2" r="1.1" fill="#e6e8ec"/></svg>`;
}

/** Top-down car for colour swatches. */
export function carTop(color: string) {
  return `<svg viewBox="0 0 24 40" aria-hidden="true"><rect x="2.5" y="3" width="19" height="34" rx="7" fill="${color}" stroke="#22324b" stroke-width="1.6"/><rect x="5.5" y="12" width="13" height="13" rx="3.5" fill="#2f3e57"/><rect x="7" y="14" width="10" height="9" rx="2" fill="${color}"/><rect x="10.5" y="4" width="3" height="8" rx="1" fill="#fff" opacity=".85"/><rect x="4.5" y="4.5" width="4" height="2.2" rx="1" fill="#fff8e0"/><rect x="15.5" y="4.5" width="4" height="2.2" rx="1" fill="#fff8e0"/></svg>`;
}

export const SQUIGGLE = `<svg class="squig" viewBox="0 0 200 12" aria-hidden="true"><path d="M3 8 Q 20 2 38 7 T 75 6 T 112 7 T 150 5 T 197 6" fill="none" stroke="#e8544a" stroke-width="3" stroke-linecap="round"/></svg>`;
