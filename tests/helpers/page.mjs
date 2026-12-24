// A small stand-in for the page, for tests of code that app.js loads on demand and hands its own helpers to
// (public/crew.js, public/flightlog.js): elements that keep their text, class, children and what happens on a press.
export class Node {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text ?? '', className: cls || '', kids: [], attrs: {}, on: {}, value: '', checked: false}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new Node('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  focus() { this.focused = true; }
  querySelector(css) { const [, name, value] = /^\[([\w-]+)="([^"]*)"\]$/.exec(css) || []; return name ? this.find(n => n.attrs[name] === value)[0] ?? null : null; }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
export const el = (tag, text, cls) => new Node(tag, text, cls);
export const block = (p, ...k) => { p.append(...k.filter(Boolean)); return p; };
export function tools(over = {}) {
  const calls = [], said = [];
  return {calls, said, el, block, button: (label, action, cls) => { const b = el('button', label, cls); b.addEventListener('click', action); return b; },
    link: (label, href, cls) => Object.assign(el('a', label, cls), {href}), outLink: (label, href, cls) => Object.assign(el('a', label, cls), {href, target: '_blank'}), svgEl: (tag, attrs) => Object.assign(el(tag), {attrs: {...Object.fromEntries(Object.entries(attrs || {}).map(([k, v]) => [k, String(v)]))}}),
    newPanel: (title, body) => block(el('section', '', 'panel'), el('h2', title), body && el('p', body)), t: s => s, tf: (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]),
    api: async (path, body) => { calls.push([path, body]); return over.answer ?? {}; }, notify: s => said.push(s), confirm: () => true, render: async () => calls.push(['render']), day: s => `day ${s}`,
    birdBadge: (bird, more) => bird ? el('span', '', `bird-${bird} feathers-${more?.feathers || 0}`) : null, birdShapes: bird => [el('path', '', bird)], storyHref: id => `/story/${id}`, storyLang: n => n,
    preview: false, username: 'robin_the_very_long_name', width: 1100, ...over};
}
// Presses the button with this label (the first one, or the nth), and waits for what it does.
export const press = (page, label, n = 0) => {
  const b = page.find(x => x.tag === 'button' && x.textContent === label)[n];
  if (!b) throw new Error(`No "${label}" button. There are: ${page.find(x => x.tag === 'button').map(x => x.textContent).join(', ')}`);
  return b.on.click[0]();
};
export const has = (page, label) => page.find(x => x.tag === 'button' && x.textContent === label).length;
