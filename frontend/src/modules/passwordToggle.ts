/**
 * The show/hide control of a password field: an eye icon inside the first field (paths copied from the Keycloak theme,
 * keycloak/themes/japan-trip/login/resources/img/eye.svg and eye-off.svg), one button for the fields it controls.
 * The accessible name changes with the state ("Show password" / "Hide password"); the icon differs in shape, so the
 * state is not carried by colour. Built with the DOM (no innerHTML). Styles: `.input-toggle`, `.pw-toggle` in account.css.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

const EYE: Array<[string, Record<string, string>]> = [
  ['path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z' }],
  ['circle', { cx: '12', cy: '12', r: '3' }],
];
const EYE_OFF: Array<[string, Record<string, string>]> = [
  ['path', { d: 'M3 3l18 18' }],
  ['path', { d: 'M10.6 10.6a3 3 0 0 0 4.2 4.2' }],
  ['path', { d: 'M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2' }],
  ['path', { d: 'M6.1 6.1A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4-.8' }],
];

function icon(shapes: Array<[string, Record<string, string>]>): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  })) svg.setAttribute(k, v);
  for (const [tag, attrs] of shapes) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}

export interface PasswordToggleOptions {
  id: string;
  /** Every field the button shows or hides (the first one is the one it sits in). */
  inputs: HTMLInputElement[];
  showLabel: string;
  hideLabel: string;
}

/** Put the first input in a wrapper with the toggle inside it; returns the wrapper to use in the form. */
export function withPasswordToggle(options: PasswordToggleOptions): { wrapper: HTMLElement; button: HTMLButtonElement } {
  const { inputs } = options;
  const wrapper = document.createElement('div');
  wrapper.className = 'input-toggle';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = options.id;
  button.className = 'pw-toggle';
  button.setAttribute('aria-label', options.showLabel);
  button.setAttribute('aria-controls', inputs.map((i) => i.id).join(' '));
  button.appendChild(icon(EYE));
  button.addEventListener('click', () => {
    const show = inputs[0]!.type === 'password';
    for (const input of inputs) input.type = show ? 'text' : 'password';
    button.setAttribute('aria-label', show ? options.hideLabel : options.showLabel);
    button.replaceChildren(icon(show ? EYE_OFF : EYE));
  });
  wrapper.append(inputs[0]!, button);
  return { wrapper, button };
}
