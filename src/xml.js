// A small XML reader: elements with their attributes, children and text, enough for the files read here (COLLADA
// models, the Home.xml of Sweet Home 3D). It follows no reference to anything outside the text: a DOCTYPE is skipped.
import { fail } from './house.js';

const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = s =>
  s.includes('&')
    ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
        if (e[0] !== '#') return NAMED[e] ?? all;
        const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
    : s;

/** An element: { name, attrs, kids, text }. Names lose their namespace prefix. */
class Element {
  constructor(name, attrs) {
    this.name = name;
    this.attrs = attrs;
    this.kids = [];
    this.text = '';
  }
  /** The children with a name. */
  all(name) {
    return this.kids.filter(k => k.name === name);
  }
  /** The first child with a name; more names go down one level each. */
  get(...names) {
    let at = this;
    for (const n of names) {
      at = at && at.kids.find(k => k.name === n);
      if (!at) return null;
    }
    return at;
  }
  /** Every element below, at any depth, or those with a name. */
  deep(name = null, into = []) {
    for (const k of this.kids) {
      if (name === null || k.name === name) into.push(k);
      k.deep(name, into);
    }
    return into;
  }
}

/** The root element of an XML text. */
export function parseXml(text, name = 'the XML') {
  const broken = why => fail(`${name} is not XML that can be read: ${why}`),
    top = new Element('', {}),
    open = [top];
  let i = 0;
  const past = (mark, from) => {
    const j = text.indexOf(mark, from);
    if (j < 0) throw broken(`no ${mark} after character ${from}`);
    return j + mark.length;
  };
  while (i < text.length) {
    const lt = text.indexOf('<', i),
      into = open[open.length - 1];
    if (lt !== i) into.text += plain(text.slice(i, lt < 0 ? text.length : lt));
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) i = past('-->', lt);
    else if (text.startsWith('<![CDATA[', lt)) {
      i = past(']]>', lt);
      into.text += text.slice(lt + 9, i - 3);
    } else if (text.startsWith('<?', lt)) i = past('?>', lt);
    else if (text.startsWith('<!', lt)) {
      // a DOCTYPE, with its own [ ... ] or not
      const gt = past('>', lt),
        br = text.indexOf('[', lt);
      i = br > 0 && br < gt ? past('>', past(']', br)) : gt;
    } else if (text[lt + 1] === '/') {
      i = past('>', lt);
      const n = text
        .slice(lt + 2, i - 1)
        .trim()
        .replace(/^.*:/, '');
      if (open.length < 2 || into.name !== n) throw broken(`</${n}> closes ${into.name || 'nothing'}`);
      open.pop();
    } else {
      // the end of the tag is the first ">" outside quotes
      let j = lt + 1,
        quote = '';
      for (; j < text.length; j++) {
        const c = text[j];
        if (quote) {
          if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
      }
      if (j >= text.length) throw broken('a tag is not closed');
      const closed = text[j - 1] === '/',
        inside = text.slice(lt + 1, closed ? j - 1 : j),
        [, tag] = /^\s*([^\s/>]+)/.exec(inside) || [];
      if (!tag) throw broken(`an empty tag at character ${lt}`);
      const attrs = {};
      for (const m of inside.slice(inside.indexOf(tag) + tag.length).matchAll(/([^\s=]+)\s*=\s*("[^"]*"|'[^']*')/g))
        attrs[m[1].replace(/^.*:/, '')] = plain(m[2].slice(1, -1));
      const el = new Element(tag.replace(/^.*:/, ''), attrs);
      into.kids.push(el);
      if (!closed) open.push(el);
      i = j + 1;
    }
  }
  if (open.length > 1) throw broken(`<${open[open.length - 1].name}> is not closed`);
  if (!top.kids.length) throw broken('it has no element');
  return top.kids[0];
}
