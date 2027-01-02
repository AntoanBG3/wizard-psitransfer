import { h } from 'vue';
import icons from './icons.js';

// <icon name="check" scale="2" spin flip="vertical" title="...">, drawn as inline SVG.
// The fa-* classes are in styles.css.
function Icon({ name, title, scale, spin, flip }) {
  const entry = Object.prototype.hasOwnProperty.call(icons, name) ? icons[name] : null;
  if (!entry) return null;
  const [width, d] = entry;
  const n = Number(scale);
  const size = n > 0 ? n : 1;
  const unit = 16 * size / Math.max(width, 512);
  return h('svg', {
    class: ['fa-icon', { 'fa-spin': spin, [`fa-flip-${ flip }`]: flip }],
    style: size === 1 ? null : { fontSize: `${ size }em` },
    role: title ? 'img' : null,
    'aria-hidden': title ? null : 'true',
    width: width * unit,
    height: 512 * unit,
    viewBox: `0 0 ${ width } 512`,
    focusable: 'false',
  }, [
    title ? h('title', title) : null,
    h('g', [h('path', { d })]),
  ]);
}

Icon.props = {
  name: { type: String, required: true },
  title: String,
  scale: [Number, String],
  spin: Boolean,
  flip: String,
};

export default Icon;
