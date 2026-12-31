// The panel as a sheet you can drag: low shows almost all map, middle is the default, high gives a bigger dial.

// Which resting height a drag ends on, given where it was let go and how fast it was moving (pixels per ms, up is positive).
export function settle(height, speed, stops) {
  const heading = height + speed * 160;
  return stops.reduce((best, s, i) => (Math.abs(s - heading) < Math.abs(stops[best] - heading) ? i : best), 0);
}

// getStops() returns the three heights in pixels. onSettle() runs once the sheet has come to rest.
export function createSheet({ panel, handle, getStops, onSettle }) {
  const root = document.documentElement;
  let stop = 1;
  let height = 0;
  let drag = null;
  let timer = 0;

  function show(h) {
    const [low, mid] = getStops();
    height = h;
    root.style.setProperty('--sheet', `${h}px`);
    root.style.setProperty('--open', Math.min(1, Math.max(0, (h - low) / (mid - low))).toFixed(3));
  }
  function rest(next) {
    stop = next;
    root.classList.remove('dragging');
    root.classList.toggle('peek', stop === 0);
    handle.setAttribute('aria-expanded', stop > 0);
    show(getStops()[stop]);
    clearTimeout(timer);
    timer = setTimeout(onSettle, 60);
  }

  panel.addEventListener('pointerdown', (e) => {
    // The dial's ring and the buttons do their own thing. Everywhere else moves the sheet.
    if (!e.isPrimary || e.button || e.target.closest('#dial, #days button, #days label')) return;
    drag = { id: e.pointerId, y: e.clientY, from: height, lastY: e.clientY, lastT: e.timeStamp, speed: 0, moved: false };
  });
  panel.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const up = drag.y - e.clientY;
    if (!drag.moved) {
      if (Math.abs(up) < 6) return;
      drag.moved = true;
      panel.setPointerCapture(e.pointerId);
      root.classList.add('dragging');
      root.classList.remove('peek');
    }
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.speed = 0.6 * ((drag.lastY - e.clientY) / dt) + 0.4 * drag.speed;
    drag.lastY = e.clientY;
    drag.lastT = e.timeStamp;
    const stops = getStops();
    show(Math.min(stops[2], Math.max(stops[0], drag.from + up)));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, speed, lastT } = drag;
    drag = null;
    if (!moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);
    rest(settle(height, e.timeStamp - lastT > 80 ? 0 : speed, getStops()));
  };
  let suppressClick = false;
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);
  handle.addEventListener('click', () => { if (!suppressClick) rest(stop === 0 ? 1 : 0); });

  return {
    get height() { return getStops()[stop]; },
    open() { if (!suppressClick && stop === 0) rest(1); },
    refresh() { if (!drag) rest(stop); },
  };
}
