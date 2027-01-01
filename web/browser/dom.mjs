// Browser event and layout adapters. Application state lives in MoonBit.
import { CaptionDust } from './canvas.mjs';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dust = new CaptionDust($('captionDust'));
const meter = [...document.querySelectorAll('.wave i')];
let timer,
  request,
  parts = [],
  current = -1;

export function toast(message) {
  ($('modal')?.open ? $('modal') : document.body).append($('toast'));
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').hidden = true), 4500);
}

function icons(root, icon) {
  root.querySelectorAll('[data-i]').forEach((el) => {
    el.innerHTML = icon(el.dataset.i);
    el.removeAttribute('data-i');
  });
}

async function checked(res) {
  if (!res.ok) throw Error((await res.json()).error || '请求失败');
  return res;
}

export const browser = {
  toast,
  api(path, body, done, fail) {
    const options = body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
      : {};
    fetch('/api/' + path, options)
      .then(checked)
      .then((r) => r.json())
      .then(done)
      .catch((e) => fail(e.message));
  },
  abort() {
    request?.abort();
    request = null;
  },
  async stream(body, packet, fail) {
    this.abort();
    const controller = (request = new AbortController());
    const signal = controller.signal;
    try {
      const res = await checked(
        await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal,
        }),
      );
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (signal.aborted) return;
        if (packet(value || '', done) || done) {
          if (!done) await reader.cancel();
          break;
        }
      }
    } catch (e) {
      if (!signal.aborted) fail(e.message);
    } finally {
      if (request === controller) request = null;
    }
  },
  menu(open) {
    const wasOpen = !$('side').hidden;
    $('side').hidden = !open;
    document.querySelector('main').inert = open;
    document.body.classList.toggle('navOpen', open);
    $('menu').setAttribute('aria-expanded', String(open));
    if (open) $('closeNav').focus();
    else if (wasOpen) $('menu').focus();
  },
  dialog(title, html) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    if (!$('modal')?.open) $('modal').showModal();
  },
  caption(words) {
    current = -1;
    const fragment = document.createDocumentFragment();
    let clause, word;
    parts = words.map((unit) => {
      if (!clause) {
        clause = document.createElement('span');
        clause.className = 'clause';
        fragment.append(clause);
        word = null;
      }
      if (!word || unit.word_start) {
        word = document.createElement('span');
        word.className = unit.text.length > 14 ? 'longWord' : 'word';
        clause.append(word);
      }
      const span = document.createElement('span');
      span.className = 'part';
      span.textContent = unit.text;
      word.append(span);
      if (unit.clause_end) clause = null;
      return span;
    });
    $('stream').replaceChildren(fragment);
    $('stream').scrollTop = 0;
  },
  progress(index, heights) {
    if (reduced.matches) return;
    if (index !== current) {
      parts.forEach((span, i) => {
        const name = i < index ? 'part spoken' : i === index ? 'part current' : 'part';
        if (span.className !== name) span.className = name;
      });
      current = index;
    }
    meter.forEach((bar, i) =>
      bar.style.setProperty('--amplitude', (heights[i] * 13 + 2).toFixed(1) + 'px'),
    );
  },
  transition(dissolve) {
    if (dissolve) dust.dissolve($('stream'));
    else dust.clear();
    current = -1;
    parts = [];
  },
  scroll(reset, follow) {
    const stream = $('stream');
    if (reset) {
      stream.scrollTop = 0;
      if (stream.textContent && !reduced.matches)
        stream.animate([{ opacity: 0.58 }, { opacity: 1 }], { duration: 230, easing: 'ease-out' });
    } else if (follow) stream.scrollTop = stream.scrollHeight;
  },
  bind(dispatch, icon) {
    localStorage.removeItem('echo.session');
    icons(document, icon);
    document.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const [key, value] = Object.entries(button.dataset)[0] || ['', ''];
      dispatch('click', button.id || key, value);
    });
    document.addEventListener('submit', (e) => {
      e.preventDefault();
      dispatch('submit', e.target.id, '');
    });
    document.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' && !$('modal')?.open) dispatch('escape', '', '');
      if (e.target.id === 'message' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        $('composer').requestSubmit();
      }
    });
    document.addEventListener('input', (e) => dispatch('input', e.target.id, ''));
    $('composer').addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || reduced.matches) return;
      const box = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--light-x', Math.round(e.clientX - box.left) + 'px');
      e.currentTarget.style.setProperty('--light-y', Math.round(e.clientY - box.top) + 'px');
    });
    for (const id of ['file', 'zip'].filter($))
      $(id).onchange = async (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          if (id === 'file') {
            if (f.size > 480000) throw Error('请投递 12 万字以内的文本');
            dispatch('file', f.name, await f.text());
          } else {
            const res = await checked(
              await fetch('/api/restore', {
                method: 'POST',
                headers: { 'Content-Type': 'application/zip' },
                body: f,
              }),
            );
            dispatch('restored', String((await res.json()).count), '');
          }
        } catch (err) {
          toast(err.message);
        }
      };
    window.addEventListener('pagehide', () => dispatch('hide', '', ''));
  },
};
