// The 24-hour dial. Noon is at the top, so the sun rises on the left and sets on the right.
// One full turn is one day: turning past midnight carries on into the next (or previous) day.
const SVG = 'http://www.w3.org/2000/svg';
const DAY = 1440;
const R = 118;

const at = (minutes, r) => {
  const a = ((minutes - DAY / 2) / DAY) * 2 * Math.PI;
  return [Math.sin(a) * r, -Math.cos(a) * r];
};

// Shortest way round from one angle to another, in degrees.
export const turnBetween = (from, to) => ((((to - from + 180) % 360) + 360) % 360) - 180;
export const dayArc = (sunrise, sunset) =>
  `M${at(sunrise, R)} A${R} ${R} 0 ${sunset - sunrise > DAY / 2 ? 1 : 0} 1 ${at(sunset, R)}`;

// onTurn(minutes) runs while turning, with how far the dial moved. onRelease() runs when let go.
export function createDial(svg, { onTurn, onRelease }) {
  const add = (tag, attrs, text) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    svg.append(el);
    return el;
  };
  add('circle', { r: R, class: 'dial-night' });
  const day = add('path', { class: 'dial-day' });
  for (let h = 0; h < 24; h++) {
    const major = h % 6 === 0;
    const [x1, y1] = at(h * 60, 139), [x2, y2] = at(h * 60, major ? 147 : 143);
    add('line', { x1, y1, x2, y2, class: major ? 'dial-tick major' : 'dial-tick' });
  }
  for (const [m, r, label] of [[0, 91, '12 AM'], [360, 171, '6 AM'], [720, 91, 'Noon'], [1080, 171, '6 PM']]) {
    const [x, y] = at(m, r);
    add('text', { x, y, class: 'dial-label' }, label);
  }
  const knob = add('circle', { r: 22, class: 'dial-knob' });
  add('circle', { r: 118, class: 'dial-grab' }); // an unseen wide ring to hold: fingers need more room than the line

  let last = null;
  const angle = (e) => {
    const b = svg.getBoundingClientRect();
    return (Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180) / Math.PI;
  };
  svg.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    last = angle(e);
  });
  svg.addEventListener('pointermove', (e) => {
    if (last === null || !e.isPrimary) return;
    const now = angle(e);
    onTurn((turnBetween(last, now) / 360) * DAY);
    last = now;
  });
  const release = () => {
    if (last === null) return;
    last = null;
    onRelease();
  };
  svg.addEventListener('pointerup', release);
  svg.addEventListener('pointercancel', release);

  return {
    get turning() { return last !== null; },
    render({ minutes, sunrise, sunset }) {
      day.setAttribute('d', dayArc(sunrise, sunset));
      const [x, y] = at(minutes, R);
      knob.setAttribute('cx', x);
      knob.setAttribute('cy', y);
    },
  };
}
