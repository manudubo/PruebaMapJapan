const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Inline SVG for a password-checklist row: a tick when the rule is met, a dash when it is not yet.
 * Same style as the other icons (24 viewBox, stroke currentColor), no emoji or text glyph. It is
 * decorative (aria-hidden): the row's visually hidden "(met)" / "(not met)" text carries the state,
 * and the two shapes differ so the state is not conveyed by colour alone.
 */
export function ruleIcon(met: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', met ? 'M20 6L9 17l-5-5' : 'M6 12h12');
  svg.appendChild(path);
  return svg;
}
